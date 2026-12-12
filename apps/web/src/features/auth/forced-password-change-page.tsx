import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useCurrentUser, useLogout } from '@/app/auth';
import { Button } from '@/components/ui/button';
import { AuthLayout } from './auth-layout';
import { ChangePasswordForm } from './change-password-form';

export function ForcedPasswordChangePage() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const logout = useLogout();

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold tracking-tight">Set a new password</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {user.mustChangePassword
          ? 'Your account was created with a temporary password. Choose a new one to continue.'
          : 'Choose a new password.'}
      </p>
      <div className="mt-8">
        <ChangePasswordForm
          email={user.email}
          submitLabel="Save and continue"
          onDone={() => {
            toast.success('Password changed');
            void navigate('/', { replace: true });
          }}
        />
      </div>
      <Button variant="ghost" size="sm" className="mt-6" onClick={() => logout.mutate()}>
        Sign out
      </Button>
    </AuthLayout>
  );
}
