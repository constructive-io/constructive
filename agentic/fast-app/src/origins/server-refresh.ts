import { errorMessage } from '../graphql';

/** One route of the database, as the owner reads and updates it on the app's own API. */
export type RouteToucher = {
  firstRoute(): Promise<{ id: string; isActive: boolean | null } | null>;
  touchRoute(id: string, isActive: boolean | null): Promise<void>;
};

export type ServerRefresh =
  | { status: 'refreshed' | 'no-owner-session' | 'no-route' }
  | { status: 'failed'; reason: string };

/**
 * Triggers a `schema:update` notify so the GraphQL server reloads `cors_settings`
 * without waiting for its cache TTL. Never throws.
 */
export async function refreshServerCopy(
  ownerRoutes: () => Promise<RouteToucher | null>
): Promise<ServerRefresh> {
  try {
    const routes = await ownerRoutes();
    if (!routes) return { status: 'no-owner-session' };
    const route = await routes.firstRoute();
    if (!route) return { status: 'no-route' };
    await routes.touchRoute(route.id, route.isActive);
    return { status: 'refreshed' };
  } catch (err) {
    return { status: 'failed', reason: errorMessage(err) };
  }
}

export function refreshNote(refresh: ServerRefresh): string {
  switch (refresh.status) {
    case 'refreshed':
      return 'the server was asked to read it again';
    case 'no-owner-session':
      return 'the server was not asked to read it again: no app owner session is signed in for this database';
    case 'no-route':
      return 'the server was not asked to read it again: the database has no route yet';
    case 'failed':
      return `asking the server to read it again failed: ${refresh.reason}`;
  }
}
