-- 일회성 데이터 보정 (2026-12-07 작성, 12-11 반영 — 운영자 요청)
--
-- ALT-TAP 방송 내전(방 「치지직 알트탭」 cmxbu7706082e1woevhwkgpy2)에서 방을 대기실로
-- 돌린 뒤, 넥서스 대진표를 거치지 않고 토너먼트 코드로 한 판(Riot KR_8490364353,
-- 2026-12-07 01:14~01:38 KST)을 더 했다. 경기 시작·결과 입력이 없어 내전 기록이
-- 없었고, 그래서 스트리머 페이지 집계에서 빠졌다. 운영자 요청으로 이 한 판을
-- ALT-TAP 이 연 내전으로 넣는다.
--
-- 여기서는 경기 행과 참가자 명단(로스터)만 만든다. 챔피언·KDA 같은 Riot 세부 기록은
-- 비워 두고(dataCollected=false) 15분 주기 수집 작업이 riotMatchId 로 직접 받아 채운다
-- (match-data-collection.service collectMatchDataByPuuidCrossref — 저장된 Riot 매치 재조회).
--
-- 팀: Riot 100(블루) = A, 200(레드) = B. 레드 승.
-- 명단은 Riot 참가자 PUUID 와 같은 Riot 계정을 등록한 넥서스 유저만 넣는다.
-- 계정이 없는 참가자는 수집 때 Riot ID 이름으로만 기록된다.
-- 같은 Riot 매치가 이미 내전으로 들어가 있으면 아무것도 하지 않는다.

INSERT INTO "matches" (
  "id", "isInternal", "roomId", "roomIdSnapshot", "roomName", "roomIsPrivate",
  "roomTeamMode", "roomHostId", "roomHostName", "gameNumber",
  "teamAIdSnapshot", "teamAName", "teamBIdSnapshot", "teamBName",
  "winnerIdSnapshot", "winnerName", "status", "riotMatchId", "queueId",
  "gameDuration", "patchVersion", "dataCollected", "collectAttempts",
  "startedAt", "completedAt", "createdAt", "updatedAt"
)
SELECT
  'manual-kr8490364353', true, NULL, 'cmxbu7706082e1woevhwkgpy2', '치지직 알트탭', false,
  'AUTO_BALANCE', u."id", u."username", 1,
  'manual-kr8490364353-a', '블루 팀', 'manual-kr8490364353-b', '레드 팀',
  'manual-kr8490364353-b', '레드 팀', 'COMPLETED', 'KR_8490364353', 3130,
  1436, '16.23', false, 0,
  TIMESTAMP '2026-12-06 16:14:06.892', TIMESTAMP '2026-12-06 16:38:03.116',
  NOW(), NOW()
FROM "users" u
WHERE u."id" = 'cmoide9ba0000s5gx0en7ul0z'
  AND NOT EXISTS (
    SELECT 1 FROM "matches" m
    WHERE m."isInternal" = true AND m."riotMatchId" = 'KR_8490364353'
  );

INSERT INTO "match_roster_snapshots" (
  "id", "matchId", "userId", "username", "puuid", "teamSlot",
  "teamIdSnapshot", "teamName", "assignedRole", "createdAt"
)
SELECT
  'manual-kr8490364353-' || p.slot || '-' || p.role,
  'manual-kr8490364353', ra."userId", u."username", p.puuid, p.slot,
  'manual-kr8490364353-' || lower(p.slot),
  CASE p.slot WHEN 'A' THEN '블루 팀' ELSE '레드 팀' END,
  p.role::"Role", NOW()
FROM (VALUES
  ('TPZyLjG3ZtOL-EgjqqS7YI2LV2LT1WTjxZxpsqOEcMAwy6_-Uv48zPdgE8nLwEhdQXNlfaveZjAsBA', 'A', 'TOP'),
  ('F1Ol9cWJhobUFyMD396VJTj-ilodty5xTZbHjOijcWqPgCl956q9xB3D7xi3HX16K8yi9RQq4CzFPQ', 'A', 'JUNGLE'),
  ('8Puc7Kjt6gzX7_wYTFCjWF_jq192R-F2YcbVp-6pQLkfmSnQDC319qQ0ymIN8okwNbFQMpgmgs0YtA', 'A', 'MID'),
  ('LfP43QtyxZhdM0yY5U0IxzISB2OJMB-lCxiV_4fRyUa3e4VTuzfT-3iYfcbkGeD3EZDpQ1vWUfsP1Q', 'A', 'ADC'),
  ('qMMOx1Les3V9yQH6IYZ22i_to_owTCRzWdeZQxtPn2hMBllPefCcDY-eam3gZmCJww3s9VJIgFGnRg', 'A', 'SUPPORT'),
  ('EduFqW1KwkSwhTyQgFJZ2SltDY-2JBf250987FD797kC7P0zy6E9ljHAGu6KzcIfQYNpANAi00-FYQ', 'B', 'TOP'),
  ('nrf0GxEcHmGjFHrpAoOuTYxRuJ7qLdEvEO9mQlwf6CPxvOeMn7V38-uc3mNL1_pBCCs-pjUZwJ1BQw', 'B', 'JUNGLE'),
  ('x07stq1ibXVMdHK4UALSuBYhTo6zn8qRr6fwUD3x8jw3pgAVcOWgbh6qjzJQPcU3bZl4BNYkB-S4fQ', 'B', 'MID'),
  ('4lFH1PcVgdpGEx2CbtAHlDZFWOIOXhlNrlSIcdQTYKL3aEknrtdVx_qmmWhVTs_Mg9KmItV5w0j0bw', 'B', 'ADC'),
  ('syAHzlq7cYYF3867OTBEiRKOz_Frpvd5DQQzJvKqSfvMOJbND0i_6GoC-xVae_5XS41wEi7r7qOogA', 'B', 'SUPPORT')
) AS p(puuid, slot, role)
JOIN "riot_accounts" ra ON ra."puuid" = p.puuid
JOIN "users" u ON u."id" = ra."userId"
-- 위에서 경기 행이 실제로 만들어졌을 때만(이미 있던 경우엔 건너뛴다)
WHERE EXISTS (SELECT 1 FROM "matches" m WHERE m."id" = 'manual-kr8490364353')
ON CONFLICT DO NOTHING;
