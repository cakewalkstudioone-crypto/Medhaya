import type { FirebaseError } from 'firebase/app';

function extractAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as FirebaseError).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

/**
 * Firebase Authのエラーコードを分かりやすい日本語メッセージへ変換する。
 * auth/unauthorized-domain 発生時は承認済みドメイン設定手順も具体的に案内する。
 */
export function getJapaneseAuthErrorMessage(error: unknown): string {
  const code = extractAuthErrorCode(error);
  const currentHost =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : '<username>.github.io';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `このドメイン（${currentHost}）はFirebase認証の承認済みドメインに登録されていません。Firebaseコンソール「Authentication → 設定 → 承認済みドメイン」に ${currentHost} を追加してください。`;
    case 'auth/invalid-email':
      return 'メールアドレスの形式が正しくありません。';
    case 'auth/email-already-in-use':
      return 'このメールアドレスはすでに登録されています。ログイン画面からサインインしてください。';
    case 'auth/weak-password':
      return 'パスワードは6文字以上で入力してください。';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'メールアドレスまたはパスワードが正しくありません。';
    case 'auth/user-disabled':
      return 'このアカウントは現在無効化されています。';
    case 'auth/too-many-requests':
      return '試行回数が上限に達しました。しばらく時間をおいてから再度お試しください。';
    case 'auth/network-request-failed':
      return 'ネットワークに接続できませんでした。通信状況を確認して再度お試しください。';
    case 'auth/operation-not-allowed':
      return 'メール／パスワード認証が有効になっていません。Firebaseコンソール「Authentication → Sign-in method」で「メール／パスワード」を有効にしてください。';
    case 'auth/missing-email':
      return 'メールアドレスを入力してください。';
    case 'auth/missing-password':
      return 'パスワードを入力してください。';
    default: {
      if (error instanceof Error && error.message.includes('unauthorized-domain')) {
        return `このドメイン（${currentHost}）はFirebase認証の承認済みドメインに未登録です。Firebaseコンソール「Authentication → 設定 → 承認済みドメイン」へ追加してください。`;
      }
      return '認証処理に失敗しました。入力内容と通信環境をご確認のうえ、再度お試しください。';
    }
  }
}

export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
