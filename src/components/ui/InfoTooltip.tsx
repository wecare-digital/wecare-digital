/**
 * InfoTooltip — themed, accessible tooltip/popover.
 *
 * Replaces native `title=""` tooltips which (a) aren't themed, (b) don't wrap,
 * and (c) never appear on touch devices. This:
 *  - opens on hover/focus (desktop) AND tap (mobile)
 *  - renders into a portal (document.body) so it's never clipped by scroll/overflow
 *  - wraps long text, flips above/below based on available space
 *  - closes on outside tap / Escape
 *  - matches the design tokens (white surface, lime border, soft shadow)
 */
import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { colors, radius, shadow, zIndex } from '../../lib/design-tokens';

interface InfoTooltipProps {
    content: React.ReactNode;
    children?: React.ReactNode;   // trigger content (defaults to ⓘ)
    label?: string;               // accessible label
    width?: number;
    appearance?: 'workspace' | 'public';               // popover width (px)
}

const InfoTooltip: React.FC<InfoTooltipProps> = ( { content, children, label = 'More information', width = 280, appearance = 'workspace' } ) => {
    const tooltipId = useId();
    const publicAppearance = appearance === 'public';
    const [ open, setOpen ] = useState( false );
    const [ mounted, setMounted ] = useState( false );
    const [ pos, setPos ] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>( { top: 0, left: 0, placement: 'top' } );
    const triggerRef = useRef<HTMLButtonElement>( null );
    const popRef = useRef<HTMLDivElement>( null );
    const closeTimer = useRef<ReturnType<typeof setTimeout> | null>( null );
    const cancelClose = useCallback( () => {
        if ( closeTimer.current !== null ) clearTimeout( closeTimer.current );
        closeTimer.current = null;
    }, [] );
    const scheduleClose = useCallback( () => {
        cancelClose();
        // A public tooltip is hoverable and persists while its trigger has focus.
        // The short grace period lets the pointer cross the panel's 8px gap.
        closeTimer.current = setTimeout( () => {
            closeTimer.current = null;
            if ( document.activeElement !== triggerRef.current && !triggerRef.current?.matches( ':hover' ) && !popRef.current?.matches( ':hover' ) ) setOpen( false );
        }, 200 );
    }, [ cancelClose ] );
    useEffect( () => cancelClose, [ cancelClose ] );

    useEffect( () => setMounted( true ), [] );

    const reposition = useCallback( () => {
        const t = triggerRef.current;
        if ( !t ) return;
        const r = t.getBoundingClientRect();
        const margin = 8;
        const panelWidth = Math.max( 0, Math.min( width, window.innerWidth - margin * 2 ) );
        const left = Math.min(
            Math.max( margin, r.left + r.width / 2 - panelWidth / 2 ),
            Math.max( margin, window.innerWidth - panelWidth - margin )
        );
        if ( publicAppearance ) {
            const vh = window.innerHeight;
            const height = Math.min( popRef.current?.getBoundingClientRect().height || 120, Math.max( 0, vh - margin * 2 ) );
            const above = r.top - margin;
            const below = vh - r.bottom - margin;
            const placement = height + margin > below && above > below ? 'top' : 'bottom';
            const rawTop = placement === 'top' ? r.top - height - margin : r.bottom + margin;
            const top = Math.max( margin, Math.min( rawTop, vh - height - margin ) );
            setPos( { top, left, placement } );
            return;
        }
        const placement: 'top' | 'bottom' = r.top > 150 ? 'top' : 'bottom';
        setPos( { top: placement === 'top' ? r.top : r.bottom, left, placement } );
    }, [ width, publicAppearance ] );

    useEffect( () => {
        if ( !open ) return;
        reposition();
        const frame = publicAppearance ? window.requestAnimationFrame( reposition ) : null;
        const onScroll = () => reposition();
        const onKey = ( e: KeyboardEvent ) => { if ( e.key === 'Escape' ) {
            cancelClose(); setOpen( false );
            // Return focus only when it is inside the panel; hover-open must not pull focus.
            if ( popRef.current?.contains( document.activeElement ) ) triggerRef.current?.focus( { preventScroll: true } );
        } };
        const onDown = ( e: MouseEvent | TouchEvent ) => {
            const tgt = e.target as Node;
            if ( popRef.current?.contains( tgt ) || triggerRef.current?.contains( tgt ) ) return;
            cancelClose(); setOpen( false );
        };
        window.addEventListener( 'scroll', onScroll, true );
        window.addEventListener( 'resize', reposition );
        window.addEventListener( 'keydown', onKey );
        document.addEventListener( 'mousedown', onDown );
        document.addEventListener( 'touchstart', onDown );
        return () => {
            if ( frame !== null ) window.cancelAnimationFrame( frame );
            cancelClose();
            window.removeEventListener( 'scroll', onScroll, true );
            window.removeEventListener( 'resize', reposition );
            window.removeEventListener( 'keydown', onKey );
            document.removeEventListener( 'mousedown', onDown );
            document.removeEventListener( 'touchstart', onDown );
        };
    }, [ open, reposition, publicAppearance, cancelClose ] );

    return (
        <>
            <button
                ref={ triggerRef }
                type="button"
                aria-label={ label }
                aria-expanded={ publicAppearance ? undefined : open }
                aria-describedby={ open && mounted ? tooltipId : undefined }
                data-public-icon-action={ publicAppearance ? 'quiet' : undefined }
                onClick={ ( e ) => { e.stopPropagation(); if ( publicAppearance ) setOpen( true ); else setOpen( o => !o ); } }
                onMouseEnter={ () => { cancelClose(); setOpen( true ); } }
                onMouseLeave={ () => { if ( publicAppearance ) scheduleClose(); else setOpen( false ); } }
                onFocus={ () => { cancelClose(); setOpen( true ); } }
                onBlur={ () => { if ( publicAppearance ) scheduleClose(); else setOpen( false ); } }
                style={ publicAppearance ? undefined : {
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    background: 'none', border: 'none', padding: 0, margin: 0,
                    cursor: 'pointer', font: 'inherit', color: 'inherit', lineHeight: 1,
                } }
            >
                { children ?? <span aria-hidden style={ { fontSize: '0.95em', opacity: 0.85 } }>ⓘ</span> }
            </button>

            { mounted && open && createPortal(
                <div
                    ref={ popRef }
                    id={ tooltipId }
                    role="tooltip"
                    data-public-overlay-panel={ publicAppearance ? "tooltip" : undefined }
                    onClick={ ( e ) => e.stopPropagation() }
                    onMouseEnter={ publicAppearance ? cancelClose : undefined }
                    onMouseLeave={ publicAppearance ? scheduleClose : undefined }
                    style={ {
                        position: 'fixed',
                        top: pos.top,
                        left: pos.left,
                        width,
                        maxWidth: 'calc(100vw - 16px)',
                        transform: publicAppearance ? undefined : ( pos.placement === 'top' ? 'translateY(-100%) translateY(-8px)' : 'translateY(8px)' ),
                        ...( publicAppearance ? {} : {
                            background: colors.white, color: colors.text,
                            border: `1.5px solid ${colors.lime}`, borderRadius: radius.lg,
                            boxShadow: shadow.xl, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.5,
                        } ),
                        boxSizing: publicAppearance ? 'border-box' : undefined,
                        whiteSpace: 'normal',
                        wordBreak: 'break-word',
                        zIndex: zIndex.tooltip,
                        textAlign: publicAppearance ? undefined : 'left',
                    } }
                >
                    { content }
                </div>,
                document.body
            ) }
        </>
    );
};

export default InfoTooltip;
