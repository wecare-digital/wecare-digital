import { useEffect } from 'react';

/** Alternative keyboard bypass without a standalone visible control.
 * Retain the main landmark; never intercept text editing or open dialogs. */
export default function useMainContentShortcut(): void {
  useEffect( () => {
    const target = () => document.querySelector<HTMLElement>( 'main:not([aria-hidden="true"])' ) || document.getElementById( 'public-content-start' );
    target()?.setAttribute( 'aria-keyshortcuts', 'Alt+Shift+M' );
    const focusMain = ( event: KeyboardEvent ) => {
      if ( event.defaultPrevented || event.repeat || !event.altKey || !event.shiftKey
        || event.ctrlKey || event.metaKey || event.code !== 'KeyM' ) return;
      const active = document.activeElement;
      if ( active instanceof HTMLElement && active.closest( 'input,textarea,select,[contenteditable="true"],[role="dialog"],dialog[open]' ) ) return;
      if ( document.querySelector( 'dialog[open],[aria-modal="true"]' ) ) return;
      const main = target();
      if ( !main ) return;
      event.preventDefault();
      if ( !main.hasAttribute( 'tabindex' ) ) main.setAttribute( 'tabindex', '-1' );
      main.setAttribute( 'aria-keyshortcuts', 'Alt+Shift+M' );
      main.focus( { preventScroll: true } );
      main.scrollIntoView( { block: 'start', behavior: 'instant' } );
    };
    document.addEventListener( 'keydown', focusMain );
    return () => document.removeEventListener( 'keydown', focusMain );
  }, [] );
}
