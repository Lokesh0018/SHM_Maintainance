import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';

const tabs = [
  { to: 'company', label: 'Company profile' },
  { to: 'security', label: 'Security' },
  { to: 'reminders', label: 'Reminders & jobs' },
  { to: 'email', label: 'Email' },
];

export function SettingsLayout() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Company profile, account security, reminders and background jobs."
      />
      <nav aria-label="Settings sections" className="mb-6 flex gap-1 border-b">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              cn(
                '-mb-px border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors',
                isActive
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
