import { ChevronDown, LogOut, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCurrentUser, useLogout } from '../auth';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function roleLabel(roles: string[]): string {
  const role = roles[0];
  if (!role) return 'Member';
  return role
    .toLowerCase()
    .split('_')
    .map((w) => (w[0]?.toUpperCase() ?? '') + w.slice(1))
    .join(' ');
}

export function UserMenu() {
  const user = useCurrentUser();
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-full bg-white py-1 pl-1 pr-1 text-left shadow-[0_1px_3px_rgb(15_23_42/0.08)] ring-1 ring-border/60 transition-colors duration-200 hover:ring-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:pr-3">
        <span
          className="flex size-8 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--primary),var(--deep))] text-xs font-semibold text-white"
          aria-hidden
        >
          {initials(user.name)}
        </span>
        <span className="hidden min-w-0 leading-tight md:block">
          <span className="block max-w-40 truncate text-[13px] font-medium">{user.name}</span>
          <span className="block max-w-40 truncate text-[11px] text-muted-foreground">
            {roleLabel(user.roles)}
          </span>
        </span>
        <ChevronDown className="hidden size-4 text-muted-foreground md:block" aria-hidden />
        <span className="sr-only">Open account menu</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <p className="font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate('/settings/security')}>
          <ShieldCheck /> Security settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() =>
            logout.mutate(undefined, {
              onSuccess: () => toast.success('Signed out'),
              onError: () =>
                toast.error(
                  'Sign-out could not be confirmed by the server; local session cleared.',
                ),
            })
          }
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
