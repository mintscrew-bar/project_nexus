//! LCU 자격 정보 — 클라이언트가 켜질 때마다 포트·비밀번호가 바뀐다.

/// `https://127.0.0.1:{port}` 에 `riot:{password}` Basic 인증으로 붙는다
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LcuCredentials {
    pub port: u16,
    pub password: String,
}

/// `LeagueClientUx.exe` 명령줄에서 `--app-port=`·`--remoting-auth-token=` 을 찾는다.
/// 인자는 따옴표로 싸여 있을 수도, 아닐 수도 있다.
pub fn parse_cmdline(cmdline: &str) -> Option<LcuCredentials> {
    let port = arg_value(cmdline, "--app-port=")?.parse().ok()?;
    let password = arg_value(cmdline, "--remoting-auth-token=")?.to_string();
    if password.is_empty() {
        return None;
    }
    Some(LcuCredentials { port, password })
}

/// `key` 바로 뒤부터 따옴표·공백 전까지
fn arg_value<'a>(cmdline: &'a str, key: &str) -> Option<&'a str> {
    let start = cmdline.find(key)? + key.len();
    let rest = &cmdline[start..];
    let end = rest
        .find(|c: char| c == '"' || c.is_whitespace())
        .unwrap_or(rest.len());
    Some(&rest[..end])
}

/// 설치 폴더 `lockfile` — `이름:pid:포트:비밀번호:프로토콜`
pub fn parse_lockfile(contents: &str) -> Option<LcuCredentials> {
    let parts: Vec<&str> = contents.trim().split(':').collect();
    if parts.len() < 5 {
        return None;
    }
    let port = parts[2].parse().ok()?;
    let password = parts[3].to_string();
    if password.is_empty() {
        return None;
    }
    Some(LcuCredentials { port, password })
}

/// 자격 정보를 어디서 읽을지 — 윈도우 앱은 프로세스 명령줄 → lockfile 순으로 구현한다
pub trait CredentialSource {
    fn read(&self) -> Option<LcuCredentials>;
}

/// 재접속 담당. **자격 정보를 들고 있지 않는다** — 밴픽 도중 클라이언트가 다시 켜지면
/// 포트·비밀번호가 바뀌므로 시도할 때마다 새로 읽어야 한다.
#[derive(Debug, Default)]
pub struct Reconnector {
    attempts: u64,
}

impl Reconnector {
    pub fn next_attempt(&mut self, source: &impl CredentialSource) -> Option<LcuCredentials> {
        self.attempts += 1;
        source.read()
    }

    /// 지금까지 시도한 횟수 — 로그용
    pub fn attempts(&self) -> u64 {
        self.attempts
    }
}
