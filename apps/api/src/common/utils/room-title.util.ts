/**
 * 화면·공지에 보여줄 방 제목.
 *
 * 지금은 방장이 적은 이름 그대로다. 제목 앞에 붙일 표시가 생기면 저장하지 말고
 * 여기 한 곳에서 붙인다 — 저장해 두면 제목을 고칠 때마다 겹쳐 붙거나 사라진다.
 */
export function roomDisplayName(room: { name: string }): string {
  return room.name;
}
