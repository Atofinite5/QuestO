import React, { useState } from 'react';
import { 
  Building2, Plus, Search, ShieldCheck, Cpu, 
  Layers, HardDrive, DollarSign, Activity, Check, 
  ExternalLink, Key, Clock, AlertTriangle 
} from 'lucide-react';

interface TenantOrg {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'PROVISIONING' | 'SUSPENDED';
  plan: 'Enterprise 2.0' | 'Growth Scale' | 'Starter';
  currency: 'USD' | 'INR' | 'EUR';
  memberCount: number;
  aiTokensUsed: string;
  createdAt: string;
  region: string;
}

const INITIAL_ORGS: TenantOrg[] = [
  {
    id: 'org-questo-primary',
    name: 'Questo Technologies',
    slug: 'questo-tech',
    status: 'ACTIVE',
    plan: 'Enterprise 2.0',
    currency: 'USD',
    memberCount: 24,
    aiTokensUsed: '1,420,500',
    createdAt: '2026-08-14',
    region: 'ap-south-1',
  },
  {
    id: 'org-acme-corp',
    name: 'Acme Systems Corp',
    slug: 'acme-systems',
    status: 'ACTIVE',
    plan: 'Growth Scale',
    currency: 'USD',
    memberCount: 8,
    aiTokensUsed: '342,100',
    createdAt: '2026-10-02',
    region: 'us-east-1',
  },
  {
    id: 'org-vertex-labs',
    name: 'Vertex Robotics Labs',
    slug: 'vertex-robotics',
    status: 'PROVISIONING',
    plan: 'Enterprise 2.0',
    currency: 'USD',
    memberCount: 15,
    aiTokensUsed: '84,000',
    createdAt: '2026-11-20',
    region: 'eu-central-1',
  },
];

export const PlatformAdminPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'organizations' | 'limits' | 'audit'>('organizations');
  const [searchQuery, setSearchQuery] = useState('');
  const [orgs, setOrgs] = useState<TenantOrg[]>(INITIAL_ORGS);
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgPlan, setNewOrgPlan] = useState<'Enterprise 2.0' | 'Growth Scale' | 'Starter'>('Enterprise 2.0');

  const filteredOrgs = orgs.filter(o => 
    o.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    o.slug.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleProvision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName) return;

    const newOrg: TenantOrg = {
      id: `org-${Date.now()}`,
      name: newOrgName,
      slug: newOrgName.toLowerCase().replace(/[^a-z0-9]/g, '-'),
      status: 'ACTIVE',
      plan: newOrgPlan,
      currency: 'USD',
      memberCount: 1,
      aiTokensUsed: '0',
      createdAt: new Date().toISOString().split('T')[0],
      region: 'us-east-1',
    };

    setOrgs(prev => [newOrg, ...prev]);
    setNewOrgName('');
    setShowProvisionModal(false);
  };

  return (
    <div className="min-h-screen bg-zinc-50/50 dark:bg-zinc-950 p-4 sm:p-6 lg:p-8 space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-mono font-semibold mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Control Plane • SUPER ADMIN</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Platform Multi-Tenant Governance
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Manage all tenant organizations, dedicated cryptographic boundaries, plans, and system compute quotas.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowProvisionModal(true)}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Provision Tenant Org</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-1">
        {[
          { id: 'organizations', label: 'Organizations & Tenants', icon: <Building2 className="w-3.5 h-3.5" /> },
          { id: 'limits', label: 'Plans & System Limits', icon: <Layers className="w-3.5 h-3.5" /> },
          { id: 'audit', label: 'Platform Audit Log', icon: <Activity className="w-3.5 h-3.5" /> },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
              activeTab === tab.id
                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {activeTab === 'organizations' && (
        <div className="space-y-4">
          {/* Search bar */}
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search tenant name or slug..."
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <span className="text-xs text-zinc-400 font-mono">
              {filteredOrgs.length} tenant{filteredOrgs.length === 1 ? '' : 's'} registered
            </span>
          </div>

          {/* Table */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-xs">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 text-zinc-400 uppercase font-semibold">
                  <th className="text-left px-5 py-3">Organization</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">Plan</th>
                  <th className="text-left px-4 py-3">Members</th>
                  <th className="text-left px-4 py-3">Agent Compute Units</th>
                  <th className="text-left px-4 py-3">Region</th>
                  <th className="text-left px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {filteredOrgs.map(org => (
                  <tr key={org.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
                          {org.name[0]}
                        </div>
                        <div>
                          <p className="font-semibold text-zinc-900 dark:text-white">{org.name}</p>
                          <p className="font-mono text-[10px] text-zinc-400">{org.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${
                        org.status === 'ACTIVE' 
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' 
                          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                      }`}>
                        {org.status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-zinc-700 dark:text-zinc-300">
                      {org.plan}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-zinc-600 dark:text-zinc-400">
                      {org.memberCount} seats
                    </td>
                    <td className="px-4 py-3.5 font-mono text-indigo-600 dark:text-indigo-400">
                      {org.aiTokensUsed}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-zinc-500">
                      {org.region}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-zinc-400">
                      {org.createdAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'limits' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { plan: 'Starter', price: '$29/mo', quota: '500k Tokens', seats: '5 Seats', rls: 'Shared DB / RLS' },
            { plan: 'Growth Scale', price: '$199/mo', quota: '5M Tokens', seats: '25 Seats', rls: 'Dedicated Schema' },
            { plan: 'Enterprise 2.0', price: '$999/mo', quota: 'Unlimited Agent Compute', seats: 'Custom Seats', rls: 'Isolated Tenant DB' },
          ].map(p => (
            <div key={p.plan} className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
              <div>
                <span className="text-xs font-mono uppercase text-indigo-600 dark:text-indigo-400 font-bold">Tier</span>
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">{p.plan}</h3>
                <p className="text-xl font-bold text-zinc-900 dark:text-zinc-100 mt-1">{p.price}</p>
              </div>
              <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800 pt-3">
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{p.quota}</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{p.seats}</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{p.rls}</span>
                </li>
              </ul>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'audit' && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-3">
          <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Security & Cryptographic Audit Stream</h3>
          <div className="space-y-2 font-mono text-[11px] text-zinc-500">
            <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 flex items-center justify-between">
              <span>[2026-11-24 17:42:01] TENANT_PROVISIONED: Acme Systems Corp (ap-south-1)</span>
              <span className="text-emerald-500">200 OK</span>
            </div>
            <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 flex items-center justify-between">
              <span>[2026-11-24 16:11:32] RLS_ENFORCEMENT_CHECK: 100% compliant across 8 tables</span>
              <span className="text-indigo-500">PASSED</span>
            </div>
            <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 flex items-center justify-between">
              <span>[2026-11-24 15:02:19] SENTINEL_AGENT_KEY_ROTATED: Automated weekly rotation</span>
              <span className="text-emerald-500">SUCCESS</span>
            </div>
          </div>
        </div>
      )}

      {/* Provision Modal */}
      {showProvisionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Provision New Tenant Organization</h3>
            <form onSubmit={handleProvision} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1">Company / Tenant Name</label>
                <input
                  type="text"
                  required
                  value={newOrgName}
                  onChange={e => setNewOrgName(e.target.value)}
                  placeholder="e.g. Apex Dynamics Ltd"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1">Tier Plan</label>
                <select
                  value={newOrgPlan}
                  onChange={e => setNewOrgPlan(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-500"
                >
                  <option value="Enterprise 2.0">Enterprise 2.0</option>
                  <option value="Growth Scale">Growth Scale</option>
                  <option value="Starter">Starter</option>
                </select>
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowProvisionModal(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  Provision Org
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
