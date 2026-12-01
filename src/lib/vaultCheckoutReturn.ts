/** UI-only Vault return hint. Never authorizes a payment or file access. */
const KEY = 'wecare.vault.websiteCheckoutReturnFile';
const FILE_ID = /^[A-Za-z0-9_-]{1,120}$/;
const ATTEMPT_ID = /^[A-Za-z0-9_-]{1,128}$/;

type Hint = { fileId: string; basket: string; attemptId?: string };
function read(): Hint | null {
  try {
    const hint = JSON.parse( window.sessionStorage.getItem( KEY ) || 'null' ) as Partial<Hint> | null;
    if ( !hint || typeof hint.fileId !== 'string' || !FILE_ID.test( hint.fileId )
      || typeof hint.basket !== 'string' || !hint.basket || hint.basket.length > 512
      || ( hint.attemptId !== undefined && ( typeof hint.attemptId !== 'string' || !ATTEMPT_ID.test( hint.attemptId ) ) ) ) return null;
    return hint as Hint;
  } catch { return null; }
}
export function forgetVaultCheckoutReturn (): void {
  try { window.sessionStorage.removeItem( KEY ); } catch { /* storage optional */ }
}
export function rememberVaultCheckoutReturn ( fileId: string, basket: string ): void {
  forgetVaultCheckoutReturn();
  if ( !FILE_ID.test( fileId ) || !basket || basket.length > 512 ) return;
  try { window.sessionStorage.setItem( KEY, JSON.stringify( { fileId, basket } ) ); } catch { /* optional navigation hint */ }
}
export function bindVaultCheckoutReturn ( attemptId: string, basket: string ): void {
  const hint = read();
  if ( !hint || hint.basket !== basket || !ATTEMPT_ID.test( attemptId )
    || ( hint.attemptId && hint.attemptId !== attemptId ) ) return;
  try { window.sessionStorage.setItem( KEY, JSON.stringify( { ...hint, attemptId } ) ); } catch { /* optional navigation hint */ }
}
export function vaultCheckoutReturnFor ( attemptId: string ): string {
  const hint = read();
  return hint?.attemptId === attemptId && ATTEMPT_ID.test( attemptId ) ? hint.fileId : '';
}
