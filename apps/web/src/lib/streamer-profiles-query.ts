/**
 * 내 방송 채널(스트리머 프로필) 목록 쿼리 키.
 *
 * 방송 화면(/streaming)이 이 목록으로 「조작」·「꾸미기」 탭을 보여 줄지 정하고,
 * 「연결」 탭의 채널 설정(StreamerSettingsSection)이 등록·삭제 뒤 이 키를 무효화한다.
 * 두 곳이 같은 키를 쓰도록 한 곳에 둔다.
 */
export const MY_STREAMER_PROFILES_KEY = ["streaming", "my-profiles"] as const;
