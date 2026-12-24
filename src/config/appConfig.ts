const rawAdminUids =
  typeof import.meta.env.VITE_ADMIN_UIDS === 'string'
    ? import.meta.env.VITE_ADMIN_UIDS
    : '';

const parsedAdminUids: readonly string[] = rawAdminUids
  .split(',')
  .map((uid) => uid.trim())
  .filter((uid) => uid.length > 0);

/**
 * アプリ全体の公開設定（GitHub Pages静的配信向け）
 * アプリ名・CSV配信先・管理者UIDはここで一括変更できます。
 */
export const APP_CONFIG = {
  /** アプリ名（仮称） */
  APP_NAME: 'MedHaya',
  /** サブタイトル */
  APP_SUBTITLE: '医学部 早押しクイズ',
  /**
   * 問題CSVの取得URL
   * デフォルトは同一オリジンの public/questions.csv（./questions.csv）。
   * GitHub Actions待ちを省きたい場合は raw.githubusercontent.com のURLへ変更可能。
   */
  QUESTIONS_CSV_URL: './questions.csv',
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
