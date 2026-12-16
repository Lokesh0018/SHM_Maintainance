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
      <nav
        aria-label="Settings sections"
        className="glass no-scrollbar mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1"
      >
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              cn(
                'shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                isActive
                  ? 'bg-deep text-white shadow-[0_8px_18px_-10px_rgb(29_79_145/0.8)]'
                  : 'text-muted-foreground hover:bg-white hover:text-foreground',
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
