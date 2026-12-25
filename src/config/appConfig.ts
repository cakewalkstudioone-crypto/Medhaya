const rawAdminUids =
  typeof import.meta.env.VITE_ADMIN_UIDS === 'string'
    ? import.meta.env.VITE_ADMIN_UIDS
    : '';

const parsedAdminUids: readonly string[] = rawAdminUids
  .split(',')
  .map((uid) => uid.trim())
  .filter((uid) => uid.length > 0);

/**
 * 読み込む問題CSVファイル一覧（public/ 配下 または raw.githubusercontent.com URL）
 * 分割運用する場合は配列にパスを追加してください。
 * 例: ['./questions.csv', './questions_cbt.csv', './questions_kokushi.csv']
 */
const QUESTION_CSV_URLS: readonly string[] = ['./questions.csv'];

/**
 * アプリ全体の公開設定（GitHub Pages静的配信向け）
 * アプリ名・CSV配信先・管理者UIDはここで一括変更できます。
 */
export const APP_CONFIG = {
  /** アプリ名（仮称） */
  APP_NAME: 'MedHaya',
  /** サブタイトル */
  APP_SUBTITLE: '医学部 早押しクイズ',
  /** 互換用：先頭CSVのURL */
  QUESTIONS_CSV_URL: QUESTION_CSV_URLS[0] ?? './questions.csv',
  /** 複数CSV対応：並列取得して結合する問題CSVのURL一覧 */
  QUESTIONS_CSV_URLS: QUESTION_CSV_URLS,
  /** localStorageの問題キャッシュキー */
  QUESTIONS_CACHE_KEY: 'medhaya_questions_cache_v1',
  /** localStorageのSEミュート状態キー */
  SOUND_MUTE_STORAGE_KEY: 'medhaya_sound_muted_v1',
  /**
   * 提案管理画面（/#/admin/proposals）を開ける管理者のFirebase Auth UID一覧
   * GitHub Secrets（VITE_ADMIN_UIDS）または .env.local のカンマ区切り値から読み込みます。
   * Firestoreセキュリティルール側にも同じUIDを設定してください。
   */
  ADMIN_UIDS: parsedAdminUids,
} as const;

export function isAdminUid(uid: string | null | undefined): boolean {
  if (!uid) return false;
  return APP_CONFIG.ADMIN_UIDS.includes(uid);
}
