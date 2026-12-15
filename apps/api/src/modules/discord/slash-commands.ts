import {
  ChannelType,
  SlashCommandBuilder,
  type RESTPostAPIApplicationCommandsJSONBody,
} from "discord.js";

/**
 * 봇이 디스코드에 등록하는 명령 목록.
 *
 * 봇 서비스에서 떼어 둔 이유는 등록 모양을 테스트로 고정하려는 것이다 —
 * 선택지가 남아 있으면 디스코드 화면에서 계속 고를 수 있다.
 */
export function buildSlashCommands(): RESTPostAPIApplicationCommandsJSONBody[] {
  return [
    new SlashCommandBuilder()
      .setName("nexus")
      .setDescription("Nexus 내전 토너먼트 명령어")
      .addSubcommand((sub) =>
        sub.setName("help").setDescription("모든 명령어 도움말 보기"),
      )
      .addSubcommand((sub) =>
        sub.setName("link").setDescription("Discord 계정을 Nexus에 연동"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("profile")
          .setDescription("내 프로필 또는 다른 유저 프로필 보기")
          .addUserOption((option) =>
            option
              .setName("user")
              .setDescription("프로필을 볼 유저 (선택사항)")
              .setRequired(false),
          ),
      )
      .addSubcommand((sub) =>
        sub.setName("rooms").setDescription("현재 활성화된 내전 방 목록 보기"),
      )
      .addSubcommand((sub) =>
        sub.setName("team").setDescription("현재 참가 중인 팀 정보 보기"),
      )
      .addSubcommand((sub) =>
        sub.setName("auction").setDescription("현재 경매 상태 확인"),
      )
      .addSubcommand((sub) =>
        sub.setName("match").setDescription("현재 진행 중인 매치 정보 보기"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("bracket")
          .setDescription("참가 중인 방의 대진표(브래킷) 보기"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("stats")
          .setDescription("내 내전 기록 보기 — 랭킹 점수·순위·KDA·칭찬")
          .addUserOption((opt) =>
            opt
              .setName("user")
              .setDescription("기록을 볼 유저 (비우면 나)")
              .setRequired(false),
          ),
      )
      .addSubcommand((sub) =>
        sub.setName("leaderboard").setDescription("내전 랭킹 상위 10명 보기"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("setup")
          .setDescription(
            "서버 설정 — 처음 설정하거나, 문제 있는 부분을 찾아 고치기 (관리자)",
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName("attendance")
          .setDescription("오늘 출석하고 메달 받기 (연속 출석 보너스)"),
      )
      .addSubcommand((sub) =>
        sub.setName("medal").setDescription("내 메달 잔액과 출석 현황 보기"),
      )
      .addSubcommand((sub) =>
        sub.setName("clan").setDescription("내가 속한 클랜 정보 보기"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("rules")
          .setDescription("서버 규칙 작성 모달을 열고 봇 메시지로 게시"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("verify")
          .setDescription("Nexus 서버 기본 역할을 받고 채널 접근 권한 열기"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("setuproles")
          .setDescription("티어/주라인/부라인/기본 역할을 자동 생성"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("setupverifypanel")
          .setDescription("현재 채널에 인증 패널(버튼+모달) 게시"),
      )
      .addSubcommand((sub) =>
        sub
          .setName("setannounce")
          .setDescription("내전 모집 공지를 받을 채널 지정")
          .addChannelOption((opt) =>
            opt
              .setName("channel")
              .setDescription("공지를 받을 텍스트 채널 (비우면 현재 채널)")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(false),
          )
          .addRoleOption((opt) =>
            opt
              .setName("role")
              .setDescription("모집 공지에 멘션할 역할 (선택)")
              .setRequired(false),
          )
          .addBooleanOption((opt) =>
            opt
              .setName("crossguild")
              .setDescription(
                "다른 서버에서 열린 내전 공지도 받을지 (기본: 받음)",
              )
              .setRequired(false),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName("schedule")
          .setDescription("내전을 예약 개설하고 모집 공지를 올린다")
          .addStringOption((opt) =>
            opt
              .setName("time")
              .setDescription(
                "예: 21:00 / 9시 / 내일 20:30 / 9월 3일 21시 / 2시간 뒤",
              )
              .setRequired(true),
          )
          .addStringOption((opt) =>
            opt
              .setName("mode")
              .setDescription("팀 구성 방식")
              .setRequired(true)
              .addChoices(
                { name: "경매 드래프트", value: "AUCTION" },
                { name: "스네이크 드래프트", value: "SNAKE_DRAFT" },
                { name: "자동 밸런스", value: "AUTO_BALANCE" },
                { name: "자유 팀 선택", value: "MANUAL_TEAM" },
              ),
          )
          .addIntegerOption((opt) =>
            opt
              .setName("size")
              .setDescription("정원 (기본: 10명)")
              .setRequired(false)
              .addChoices(
                { name: "10명 (5v5)", value: 10 },
                { name: "15명 (3팀)", value: 15 },
                { name: "20명 (4팀)", value: 20 },
                { name: "30명 (6팀)", value: 30 },
                { name: "40명 (8팀)", value: 40 },
              ),
          )
          .addStringOption((opt) =>
            opt
              .setName("name")
              .setDescription("방 이름 (비우면 예정 시각으로 자동 생성)")
              .setMaxLength(50)
              .setRequired(false),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName("linkclan")
          .setDescription("이 서버를 내 클랜과 연결 (관리자)")
          .addStringOption((opt) =>
            opt
              .setName("clan")
              .setDescription(
                "클랜 태그 또는 이름 (비우면 연결 가능한 클랜 목록)",
              )
              .setMaxLength(50)
              .setRequired(false),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName("serverstats")
          .setDescription("최근 30일 이 서버의 내전 기록 요약"),
      ),
  ].map((cmd) => cmd.toJSON());
}
