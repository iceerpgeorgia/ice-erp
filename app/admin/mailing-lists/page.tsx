import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { LIST_ADMIN_ROLES } from '@/lib/mailing-lists';
import MailingListsAdmin from '@/components/mailing-lists-admin';

// Mailing lists, which list each automatic email goes to, and the log of sent payment reports.
// Admins and system admins only.
export default async function MailingListsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/api/auth/signin');
  if (!LIST_ADMIN_ROLES.includes(String((session.user as any).role))) redirect('/');
  return (
    <div className="container mx-auto py-8">
      <MailingListsAdmin />
    </div>
  );
}
