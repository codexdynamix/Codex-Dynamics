import React from 'react';
import { Server } from 'lucide-react';
import { portalDb, type PortalClient } from '../../services/portalDatabase';

interface PortalHostingProps {
  client: PortalClient;
  onNavigate: (path: string) => void;
}

export function PortalHosting({ client, onNavigate }: PortalHostingProps) {
  const hostingList = portalDb.getHosting(client.id);

  return (
    <div className="space-y-3 font-sans">
      <div className="pb-6 border-b border-black/[0.06] dark:border-white/[0.08]">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0071E3] mb-1">
          Hosting plans
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
          Hosting
        </h1>
        <p className="text-sm text-[#86868B] mt-1">{client.company}</p>
      </div>

      {hostingList.length === 0 ? (
        <div className="p-16 text-center bg-white dark:bg-[#1C1C1E] border border-dashed border-black/[0.08] dark:border-white/[0.1] rounded-3xl">
          <Server size={40} className="text-[#86868B] mx-auto mb-3" />
          <h3 className="text-base font-semibold text-[#1D1D1F] dark:text-white">No hosting plans recorded</h3>
          <p className="text-xs text-[#86868B] mt-1 max-w-md mx-auto">
            Hosting provider, plan, and expiry details will appear here once recorded.
          </p>
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-2 ${hostingList.length > 1 ? 'lg:grid-cols-2' : ''}`}>
          {hostingList.map((host) => (
            <article
              key={host.id}
              className="p-6 rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_rgba(0,0,0,0.03)]"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                  {host.provider && (
                    <span className="text-[11px] font-semibold tracking-wide text-[#0071E3] bg-[#0071E3]/10 px-2.5 py-0.5 rounded-full">
                      {host.provider}
                    </span>
                  )}
                  <h2 className="text-lg font-semibold text-[#1D1D1F] dark:text-white mt-2 tracking-tight">
                    {host.websiteName}
                  </h2>
                  <p className="text-xs text-[#86868B] mt-0.5">{host.plan}</p>
                </div>

                <div className="text-sm sm:text-right">
                  <div className="text-xs text-[#86868B]">Plan expires</div>
                  <div className="font-medium text-[#1D1D1F] dark:text-white">
                    {host.renewalDate
                      ? new Date(`${host.renewalDate}T00:00:00`).toLocaleDateString()
                      : 'Not provided'}
                  </div>
                  <div className="mt-1 text-xs text-[#86868B]">{host.status}</div>
                </div>
              </div>

              <div className="mt-5 border-t border-black/[0.05] dark:border-white/[0.07] pt-4 text-right">
                <button
                  onClick={() => onNavigate('/portal/support')}
                  className="text-xs text-[#0071E3] hover:underline font-semibold"
                >
                  Contact support
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
