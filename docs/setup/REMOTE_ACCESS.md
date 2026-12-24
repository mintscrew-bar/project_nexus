# 원격 접속

운영 서버(FIREBAT F1, 호스트 이름 `nexus-f1`)에는 **Tailscale SSH 로만** 들어간다.
공유기 포트포워딩은 없고, 공개 웹 트래픽은 Cloudflare Tunnel 이 맡는다.

Tailscale 주소(100.x.y.z)는 이 문서에 적지 않는다 — 저장소가 공개다. 이름으로 접속하거나
`tailscale status` 로 확인한다.

## 접속

1. 접속할 기기에 Tailscale 을 설치하고 같은 계정으로 로그인한다.
2. SSH:

```bash
tailscale status | grep nexus-f1     # 보이는지, online 인지
ssh haru@nexus-f1
```

처음 접속하면 호스트 키 지문을 묻는다. 서버를 다시 깔아 키가 바뀌었으면
`ssh-keygen -R nexus-f1`(주소로 접속했다면 그 주소)로 옛 키를 지운다.

WSL 에서 접속한다면 Tailscale 이 Windows 가 아니라 **WSL 쪽**에 깔려 있어야 한다
(Windows PowerShell 에서 치면 `Connection timed out` 이 난다).

Uptime Kuma 같은 서버 로컬 화면은 SSH 터널로 본다:

```bash
ssh -L 3001:127.0.0.1:3001 haru@nexus-f1     # 브라우저에서 http://127.0.0.1:3001
```

## 서버에서 하는 일과 하지 않는 일

F1 은 운영 전용이다. 코드는 개발 PC 에서 고쳐 `main` 에 올리고, 배포는 GitHub Actions 가 한다
(CI 가 이미지를 만들어 GHCR 에 올리고, F1 의 러너가 받아서 교체한다).

서버에서 하는 일:

```bash
cd ~/projects/nexus
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"

$COMPOSE ps                              # 상태
$COMPOSE logs --tail=80 api              # 로그
$COMPOSE up -d --no-deps <service>       # 죽은 서비스 하나 다시 올리기
```

서버에서 하지 않는 일:

- **`git pull`·커밋·푸시.** 운영 클론의 파일은 배포가 맞춘다(compose·nginx 설정, `scripts/ops`, systemd 원본).
  그래서 `git status` 에 변경이 보이고 `git pull --ff-only` 는 거부될 수 있다. 클론은 git 이력을 쓰는 곳이 아니다.
  꼭 맞춰야 하면 `git fetch origin main && git reset --hard origin/main`
  (`.env.production` 은 git 이 추적하지 않아 영향이 없다).
- **빌드.** `up -d --build`·`docker build` 금지 — 컨테이너 메모리 상한 밖에서 돈다.
- **`docker compose down`**, 서비스 이름 없는 `up -d`, dev compose, `pnpm dev`.

사고 대응 명령은 [RECOVERY_PLAYBOOK.md](./RECOVERY_PLAYBOOK.md), 구조 설명은
[OPERATIONS_RECOVERY.md](./OPERATIONS_RECOVERY.md).

## 서버 쪽 유지

- 절전·최대 절전을 쓰지 않는다(Ubuntu Server 기본값이 꺼짐이다).
- Tailscale 관리 콘솔에서 이 기기의 키 만료를 꺼 둔다. 켜 두면 몇 달 뒤 접속이 조용히 끊긴다.
- BIOS 의 "AC 전원 복구 시 켜짐"을 켜 둔다 — 정전 뒤 사람 없이 켜진다.
