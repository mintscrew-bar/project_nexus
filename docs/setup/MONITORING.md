# Monitoring Setup

NEXUS는 Uptime Kuma를 기본 모니터링 도구로 쓴다. 사이트·API 응답과 DB/Redis TCP 연결을 확인하고 Discord로 장애 알림을 보낸다.
다만 Kuma 는 운영과 **같은 호스트(F1)** 에서 돌아서, F1 이 통째로 죽으면 Kuma 도 같이 죽는다 —
그 경우는 아래 표의 바깥 두 겹이 맡는다.

F1 안에서 무언가 망가지고 있는지(디스크, 컨테이너 unhealthy·재시작, OOM, SMART, 월간 복구 리허설)는
[OPERATIONS_RECOVERY.md](./OPERATIONS_RECOVERY.md)의 "호스트 감시"에 있다.

## 감시는 세 겹이다

| 겹                       | 어디서 도나                                 | 무엇을 보나                                             | 못 보는 것                                |
| ------------------------ | ------------------------------------------- | ------------------------------------------------------- | ----------------------------------------- |
| Uptime Kuma              | F1 안(컨테이너)                             | API·웹 응답, DB·Redis 연결 — 컨테이너 하나가 죽었을 때  | F1 자체가 꺼지면 같이 죽는다              |
| cron 알림(`scripts/ops`) | F1 안(호스트)                               | 디스크, 컨테이너 DNS, 백업 실패                         | cron 이 안 돌면 아무 말도 없다            |
| GitHub 예약 워크플로     | F1 밖(`uptime.yml`, `backup-freshness.yml`) | 공개 주소 응답(10분마다), R2 최신 백업 시각(매일 06:17) | 초 단위 감시는 아니다(예약 실행은 밀린다) |

F1 안의 두 겹은 정전·회선 단절·호스트 정지 때 함께 죽고 알림을 보낼 회선도 끊긴다. 바깥 겹이 그때를 맡는다.

- `외부 감시`(`uptime.yml`) — 공개 헬스체크를 세 번 찔러 연결 실패·5xx 뿐이면 "내려감"으로 보고 디스코드로 알린다. 내려간 동안은 2시간마다 다시 알리고, 돌아오면 복구를 알린다. 403·429 는 러너 IP 가 막힌 것일 수 있어 알리지 않고 실행 기록에 경고만 남긴다.
- `백업 신선도 확인`(`backup-freshness.yml`) — R2 `essential/` 의 최신 덤프가 36시간보다 오래됐거나, 없거나, 10KB 보다 작으면 알린다.
- 알림은 `NEXUS_OPS_WEBHOOK` Secret 으로 가고, 없으면 `DEPLOY_ALERT_DISCORD_WEBHOOK` 으로 간다.
- 둘 다 Actions 탭에서 `Run workflow` 로 바로 돌려 볼 수 있다.

### Uptime Kuma 는 F1 에서 다시 설정해야 한다

2026-12-18 이전 때 `uptime_kuma_data` 볼륨을 옮기지 않아 F1 의 Kuma 에는 모니터도 알림 설정도 없다. 아래 "권장 모니터" 표대로 다시 등록하거나 옛 PC 의 볼륨을 옮긴다. 그때까지는 컨테이너 하나가 죽어도 알림이 없다(공개 주소가 내려가면 `외부 감시`가 알린다).

## Uptime Kuma 실행

운영 compose에는 `uptime-kuma` 서비스가 포함되어 있다.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d uptime-kuma
```

기본 포트는 서버 로컬호스트의 `3001`이다.

```bash
curl http://127.0.0.1:3001
```

처음 접속하면 관리자 계정을 생성한다. 초기 설정 화면이 외부에 노출되지 않도록 `docker-compose.prod.yml`은 `127.0.0.1:${UPTIME_KUMA_HOST_PORT:-3001}:3001`로만 바인딩한다.

로컬 PC에서 운영 서버의 Uptime Kuma UI에 접속할 때는 SSH 터널을 사용한다.

```bash
ssh -L 3001:127.0.0.1:3001 <server>
```

그다음 브라우저에서 `http://127.0.0.1:3001`을 연다.

## 권장 모니터

Uptime Kuma의 `Add New Monitor`에서 아래 항목을 추가한다.

| 이름               | 타입     | 대상                                |
| ------------------ | -------- | ----------------------------------- |
| Nexus Website      | HTTP(s)  | `https://labs-nexus.com`            |
| Nexus API Public   | HTTP(s)  | `https://labs-nexus.com/api/health` |
| Nexus API Internal | HTTP(s)  | `http://api:4000/api/health`        |
| Nexus Web Internal | HTTP(s)  | `http://web:3000`                   |
| Postgres           | TCP Port | Host: `postgres`, Port: `5432`      |
| Redis              | TCP Port | Host: `redis`, Port: `6379`         |

내부 대상은 Uptime Kuma 컨테이너가 같은 compose 네트워크에 있기 때문에 컨테이너 서비스명으로 접근한다.

## Discord 알림

Discord 서버에 관리자 전용 채널을 만들고 `채널 편집 -> 연동 -> 웹후크`에서 웹후크 URL을 생성한다. Uptime Kuma의 `Settings -> Notifications -> Setup Notification`에서 `Discord`를 선택하고 웹후크 URL을 넣는다.

알림은 최소한 아래 이벤트를 켠다.

- Down
- Up
- Certificate expiry

## 공개 접근

Uptime Kuma는 `/status` 같은 하위 경로 배포에 적합하지 않다. 외부에서 접속해야 한다면 `status.labs-nexus.com` 같은 별도 서브도메인을 쓰고, 가능하면 Cloudflare Access나 VPN으로 관리자 화면을 보호한다.

공개 상태 페이지가 필요하면 Uptime Kuma 안에서 Status Page를 만들고, 관리자 UI와 같은 주소를 공개하기 전에 인증/접근 제어를 먼저 확정한다.

## 환경 변수

| 변수                    | 기본값 | 설명                                        |
| ----------------------- | ------ | ------------------------------------------- |
| `UPTIME_KUMA_HOST_PORT` | `3001` | 서버 로컬호스트에 바인딩할 Uptime Kuma 포트 |

`UPTIME_KUMA_HOST_PORT`는 `.env.production`에서 바꿀 수 있다. 서버에 이미 `3001`을 쓰는 프로세스가 있으면 다른 포트로 변경한다.
