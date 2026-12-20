/**
 * useUserRole — reads the signed-in Cognito user's groups from the access token
 * and derives a role + whether they are a limited-access partner (customer).
 *
 * Admin/Operator/Viewer  → internal team (full app).
 * Partner                → onboarded business customer (limited: own account only).
 */
import { useEffect, useState } from 'react';
// Configures Amplify before this module's first Auth call; see lib/amplifyConfig.ts.
import '../lib/amplifyConfig';
import { fetchAuthSession } from 'aws-amplify/auth';

type AppRole = 'Admin' | 'Operator' | 'Viewer' | 'Partner' | 'unknown';

interface UserRole {
    role: AppRole;
    groups: string[];
    isPartner: boolean;   // limited-access customer
    isAdmin: boolean;     // internal full-access
    wabaId: string | null;
    loading: boolean;
}

export function useUserRole (): UserRole {
    const [ state, setState ] = useState<UserRole>( {
        role: 'unknown', groups: [], isPartner: false, isAdmin: false, wabaId: null, loading: true,
    } );

    useEffect( () => {
        let cancelled = false;
        ( async () => {
            try
            {
                const session = await fetchAuthSession();
                // Only the access token supplies roles. Never combine claims from different sessions.
                const access = session.tokens?.accessToken?.payload;
                const identity = session.tokens?.idToken;
                if ( typeof access?.sub !== 'string' || !access.sub.trim()
                    || ( identity && identity.payload.sub !== access.sub ) ) {
                    throw new Error( 'Workspace session identity unavailable' );
                }
                const claims: unknown = access[ 'cognito:groups' ];
                const groups: string[] = Array.isArray(claims) && claims.every(group => typeof group === 'string') ? claims : [];
                const isAdmin = groups.includes( 'Admin' ) || groups.includes( 'Operator' );
                const isPartner = !isAdmin && groups.includes( 'Partner' );
                const account = identity?.payload[ 'custom:partner_waba_id' ];
                const wabaId = isPartner && typeof account === 'string' ? account.trim() || null : null;
                const role: AppRole = isAdmin
                    ? ( groups.includes( 'Admin' ) ? 'Admin' : 'Operator' )
                    : isPartner ? 'Partner' : ( groups.includes( 'Viewer' ) ? 'Viewer' : 'unknown' );

                if ( !cancelled ) setState( { role, groups, isPartner, isAdmin, wabaId, loading: false } );
            } catch
            {
                if ( !cancelled ) setState( { role: 'unknown', groups: [], isPartner: false, isAdmin: false, wabaId: null, loading: false } );
            }
        } )();
        return () => { cancelled = true; };
    }, [] );

    return state;
}

/** The only /ws route a Partner may open: their own tenant-scoped account.
 *  Every other /ws route is staff-wide and is denied client-side AND by the server. */
export { PARTNER_WS_HOME } from '../lib/wsStaffAccess';
