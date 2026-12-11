//! 롤 클라이언트(LCU) 연결 루프 — 찾기 → 웹소켓 구독 → 끊기면 2초 뒤 다시 찾기.
//!
//! **읽기만 한다.** GET 과 구독 외 요청은 보내지 않는다.
//! 자격 정보는 시도할 때마다 새로 읽는다(클라이언트가 다시 켜지면 포트·비밀번호가 바뀐다).

use crate::recorder::Recorder;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use nexus_lcu::{
    parse_cmdline, parse_lockfile, parse_wamp_message, subscribe_messages, CredentialSource,
    LcuConnection, LcuCredentials, LcuState, Reconnector, WampEvent,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::Connector;

const RETRY_EVERY: Duration = Duration::from_secs(2);
const CLIENT_PROCESS: &str = "LeagueClientUx.exe";
const DEFAULT_LEAGUE_DIR: &str = "C:/Riot Games/League of Legends/";
const RIOT_INSTALLS: &str = "C:/ProgramData/Riot Games/RiotClientInstalls.json";

type BoxError = Box<dyn std::error::Error + Send + Sync>;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

pub fn spawn(tx: watch::Sender<LcuState>, recorder: Arc<Recorder>) {
    tauri::async_runtime::spawn(async move {
        let source = WindowsSource;
        let mut reconnector = Reconnector::default();
        loop {
            match reconnector.next_attempt(&source) {
                None => set_connection(&tx, LcuConnection::Searching),
                Some(creds) => {
                    if let Err(error) = session(&creds, &tx, &recorder).await {
                        eprintln!("[nexus] 롤 클라이언트 연결 끊김: {error}");
                    }
                    // 클라이언트가 꺼지면 진행 중이던 밴픽도 끝난 것으로
                    tx.send_if_modified(|s| {
                        s.apply(WampEvent::GameflowPhase("None".into()), now_ms())
                    });
                    set_connection(&tx, LcuConnection::Disconnected);
                }
            }
            tokio::time::sleep(RETRY_EVERY).await;
        }
    });
}

fn set_connection(tx: &watch::Sender<LcuState>, connection: LcuConnection) {
    tx.send_if_modified(|s| {
        if s.connection == connection {
            return false;
        }
        s.connection = connection;
        true
    });
}

/// 접속 한 번 — 끊기면 돌아온다
async fn session(
    creds: &LcuCredentials,
    tx: &watch::Sender<LcuState>,
    recorder: &Recorder,
) -> Result<(), BoxError> {
    let auth = format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(format!("riot:{}", creds.password))
    );

    let mut request = format!("wss://127.0.0.1:{}/", creds.port).into_client_request()?;
    request.headers_mut().insert("Authorization", auth.parse()?);
    let connector = Connector::Rustls(Arc::new(local_tls_config()));
    let (mut ws, _) =
        tokio_tungstenite::connect_async_tls_with_config(request, None, false, Some(connector))
            .await?;

    set_connection(tx, LcuConnection::Connected);
    for msg in subscribe_messages() {
        ws.send(Message::Text(msg.into())).await?;
    }

    // 앱이 밴픽 도중에 켜졌을 수 있으니 지금 상태를 한 번 읽는다(로비 → 단계 → 세션 순)
    let http = reqwest::Client::builder()
        .danger_accept_invalid_certs(true) // 127.0.0.1 롤 클라이언트 자체 서명 인증서
        .timeout(Duration::from_secs(5))
        .build()?;
    let base = format!("https://127.0.0.1:{}", creds.port);
    let get = |path: &'static str| {
        let http = http.clone();
        let url = format!("{base}{path}");
        let auth = auth.clone();
        async move {
            let res = http
                .get(url)
                .header("Authorization", auth)
                .send()
                .await
                .ok()?;
            if !res.status().is_success() {
                return None;
            }
            res.json::<serde_json::Value>().await.ok()
        }
    };
    let lobby = get("/lol-lobby/v2/lobby").await;
    tx.send_if_modified(|s| s.apply(WampEvent::Lobby(lobby), now_ms()));
    if let Some(phase) = get("/lol-gameflow/v1/gameflow-phase").await {
        if let Some(phase) = phase.as_str() {
            tx.send_if_modified(|s| s.apply(WampEvent::GameflowPhase(phase.to_string()), now_ms()));
        }
    }
    if let Some(session) = get("/lol-champ-select/v1/session").await {
        tx.send_if_modified(|s| s.apply(WampEvent::ChampSelectSession(Some(session)), now_ms()));
    }

    while let Some(message) = ws.next().await {
        let message = message?;
        let Ok(text) = message.to_text() else {
            continue;
        };
        // 밴픽·게임 결과창 원본 — 기록 모드에서만 저장(결과창 stats 실제 키 확인용)
        if text.contains("lol-champ-select_v1_session")
            || text.contains("lol-end-of-game_v1_eog-stats-block")
        {
            recorder.record(text);
        }
        if let Some(event) = parse_wamp_message(text) {
            tx.send_if_modified(|s| s.apply(event, now_ms()));
        }
    }
    Ok(())
}

/// 127.0.0.1 롤 클라이언트 연결 전용 — 인증서 검사를 하지 않는다(자체 서명). 다른 연결에는 쓰지 않는다.
// ring 공급자는 양자내성 알고리즘이 없어 폐기 예정 경고가 뜨지만, 127.0.0.1 롤 클라이언트 연결 전용이라 상관없다
#[allow(deprecated)]
fn local_tls_config() -> rustls::ClientConfig {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    rustls::ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .expect("TLS 버전 설정")
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(AcceptLocalClient(provider)))
        .with_no_client_auth()
}

#[derive(Debug)]
struct AcceptLocalClient(Arc<rustls::crypto::CryptoProvider>);

impl rustls::client::danger::ServerCertVerifier for AcceptLocalClient {
    fn verify_server_cert(
        &self,
        _end_entity: &rustls::pki_types::CertificateDer<'_>,
        _intermediates: &[rustls::pki_types::CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        _ocsp_response: &[u8],
        _now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &rustls::pki_types::CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.0.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &rustls::pki_types::CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.0.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}

/// 프로세스 명령줄 → 실행 파일 옆 lockfile → 라이엇 설치 목록의 lockfile → 기본 폴더 lockfile
struct WindowsSource;

impl CredentialSource for WindowsSource {
    fn read(&self) -> Option<LcuCredentials> {
        // 진단 기록(diag) — 찾기 한 번에 걸린 시간
        let started = std::time::Instant::now();
        let found = read_credentials();
        crate::diag::note_scan(started.elapsed());
        found
    }
}

/// 프로세스 명령줄 → lockfile 순으로 롤 클라이언트 자격 정보를 찾는다
fn read_credentials() -> Option<LcuCredentials> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_cmd(UpdateKind::Always)
            .with_exe(UpdateKind::Always),
    );
    let mut dirs: Vec<PathBuf> = Vec::new();
    for process in system.processes().values() {
        if !process
            .name()
            .to_string_lossy()
            .eq_ignore_ascii_case(CLIENT_PROCESS)
        {
            continue;
        }
        let cmdline = process
            .cmd()
            .iter()
            .map(|arg| arg.to_string_lossy())
            .collect::<Vec<_>>()
            .join(" ");
        if let Some(creds) = parse_cmdline(&cmdline) {
            return Some(creds);
        }
        if let Some(dir) = process.exe().and_then(Path::parent) {
            dirs.push(dir.to_path_buf());
        }
    }
    if let Ok(json) = std::fs::read_to_string(RIOT_INSTALLS) {
        dirs.extend(
            nexus_core::league_dirs_from_riot_installs(&json)
                .into_iter()
                .map(PathBuf::from),
        );
    }
    dirs.push(PathBuf::from(DEFAULT_LEAGUE_DIR));
    dirs.iter()
        .filter_map(|dir| std::fs::read_to_string(dir.join("lockfile")).ok())
        .find_map(|contents| parse_lockfile(&contents))
}
