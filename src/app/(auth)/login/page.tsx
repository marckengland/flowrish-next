import { AuthBrandPanel } from '@/components/layout/auth-brand-panel'
import { isWaitlistEnabled } from '@/lib/waitlist'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'

export default function LoginPage() {
  return <LoginForm brand={<AuthBrandPanel />} waitlist={isWaitlistEnabled()} />
}
