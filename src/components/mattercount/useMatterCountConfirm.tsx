/**
 * Confirm step for MatterCount tools, built on the shared ui/Modal (public appearance, confirm variant).
 *
 * Public pages are not wrapped in ConfirmProvider (that dialog belongs to the staff shell), so the tools
 * own this small hook instead of the browser's native confirm box. `ask` resolves true only when the
 * user presses the confirm action; Cancel, Escape and the close button resolve false.
 */
import React from 'react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';

type Pending = { message: string; resolve: ( ok: boolean ) => void } | null;

export function useMatterCountConfirm (): [ ( message: string ) => Promise<boolean>, React.ReactNode ] {
  const [ pending, setPending ] = React.useState<Pending>( null );
  const pendingRef = React.useRef<Pending>( null );

  const settle = React.useCallback( ( ok: boolean ) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending( null );
    current?.resolve( ok );
  }, [] );

  const ask = React.useCallback( ( message: string ) => new Promise<boolean>( ( resolve ) => {
    // One question at a time: a second request while one is open is declined.
    if ( pendingRef.current ) { resolve( false ); return; }
    const next = { message, resolve };
    pendingRef.current = next;
    setPending( next );
  } ), [] );

  React.useEffect( () => () => { pendingRef.current?.resolve( false ); pendingRef.current = null; }, [] );

  const dialog = (
    <Modal
      isOpen={ pending !== null }
      onClose={ () => settle( false ) }
      title="Please confirm"
      appearance="public"
      variant="confirm"
      size="sm"
      footer={ (
        <>
          <Button variant="secondary" onClick={ () => settle( false ) }>Cancel</Button>
          <Button variant="primary" onClick={ () => settle( true ) }>Continue</Button>
        </>
      ) }
    >
      <p>{ pending?.message }</p>
    </Modal>
  );

  return [ ask, dialog ];
}
