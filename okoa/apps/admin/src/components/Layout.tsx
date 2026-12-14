import { NavLink, Outlet, useLocation } from 'react-router';
import { signOut, useSession } from '../api';
import { useStats } from '../queries';
import { CartIcon, GridIcon, MapIcon, PhoneIcon, PinIcon, RouteIcon, ShieldIcon, StoreIcon, WalletIcon } from './icons';

export function Layout() {
  const session = useSession();
  const { pathname } = useLocation();
  const stats = useStats();
  const staff = session.status === 'signedIn' ? session.staff : null;
  const pending = stats.data?.pendingReviews ?? 0;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <PinIcon size={18} color="#fff" />
          </span>
          Okoa Console
        </div>
        <nav className="nav">
          <NavLink to="/" end>
            <GridIcon /> Overview
          </NavLink>
          <NavLink to="/verification">
            <ShieldIcon /> Verification
            {pending ? <span className="count">{pending}</span> : null}
          </NavLink>
          <NavLink to="/providers">
            <StoreIcon /> Providers
          </NavLink>
          <NavLink to="/live">
            <MapIcon /> Live map
          </NavLink>
          <NavLink to="/requests">
            <RouteIcon /> Requests
          </NavLink>
          <NavLink to="/orders">
            <CartIcon /> Shop orders
          </NavLink>
          <NavLink to="/payments">
            <PhoneIcon /> Payments
          </NavLink>
          <NavLink to="/billing">
            <WalletIcon /> Billing
          </NavLink>
        </nav>
        {staff ? (
          <div className="sidebar-footer">
            <div>
              <div className="who">{staff.name}</div>
              <div className="small" style={{ color: '#98a2b3' }}>
                {staff.email} · {staff.role}
              </div>
            </div>
            <button onClick={() => void signOut()}>Sign out</button>
          </div>
        ) : null}
      </aside>
      <main className="main">
        <div key={pathname} className="page-enter">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
