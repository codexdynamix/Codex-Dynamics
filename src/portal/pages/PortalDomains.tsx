import { ArrowUpRight, Compass, Globe } from 'lucide-react';
import { portalDb, type PortalClient, type ClientDomain } from '../../services/portalDatabase';

interface PortalDomainsProps {
  client: PortalClient;
  onNavigate: (path: string) => void;
}

function formatExpiryDate(value?: string): string {
  if (!value) return 'Not provided';
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? 'Not provided'
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function PortalDomains({ client, onNavigate }: PortalDomainsProps) {
  let domains: ClientDomain[] = [];
  try {
    domains = portalDb.getDomains(client.id) || [];
  } catch (error) {
    console.error('Failed to load domains', error);
  }

  return (
    <div className="space-y-6 font-sans">
      <div className="flex items-center justify-between gap-4 border-b border-black/[0.06] pb-4 dark:border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-2xl">
            Domains
          </h1>
          <p className="mt-0.5 text-xs text-[#86868B]">{client.company}</p>
        </div>
        <button
          onClick={() => onNavigate('/portal/support')}
          className="flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-all hover:bg-[#0077ED]"
        >
          Register Domain
          <ArrowUpRight size={13} />
        </button>
      </div>

      {domains.length === 0 ? (
        <div className="rounded-3xl border border-black/[0.06] bg-white p-12 text-center dark:border-white/[0.08] dark:bg-[#1C1C1E]">
          <Compass size={32} className="mx-auto mb-2 text-[#86868B]" />
          <h3 className="text-sm font-semibold text-[#1D1D1F] dark:text-white">No Domains</h3>
          <p className="mx-auto mt-1 max-w-sm text-xs text-[#86868B]">
            Domains listed in your client account appear here.
          </p>
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-4 ${domains.length > 1 ? 'md:grid-cols-2' : ''}`}>
          {domains.map((domain) => (
            <article
              key={domain.id || domain.domainName}
              className="flex items-center justify-between gap-4 rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] dark:border-white/[0.08] dark:bg-[#1C1C1E]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0071E3]/10 text-[#0071E3]">
                  <Globe size={18} />
                </div>
                <h2 className="truncate font-mono text-base font-semibold tracking-tight text-[#1D1D1F] dark:text-white">
                  {domain.domainName}
                </h2>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-[10px] font-medium text-[#86868B]">Expires</div>
                <div className="mt-0.5 text-sm font-medium text-[#1D1D1F] dark:text-white">
                  {formatExpiryDate(domain.expirationDate)}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
