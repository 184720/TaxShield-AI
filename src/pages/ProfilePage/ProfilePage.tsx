import { useState } from 'react';
import { Building2, Save, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { PageTitle, SectionCard } from '@/components/TaxShieldPrimitives';
import { loadProfile, saveProfile } from '@/lib/taxshield-store';
import { buildProfileDesensitizerContext } from '@/modules/domain/demo-data';
import { setDesensitizerContext } from '@/modules/privacy';
import { useWorkbench } from '@/modules/workbench/workbench-context';
import type { EnterpriseProfile, Industry, TaxpayerType } from '@/modules/domain/types';

const INDUSTRY_LABEL: Record<Industry, string> = { software: '软件信息服务', trade: '商贸业', manufacturing: '制造业', catering: '餐饮业' };

export default function ProfilePage() {
  const { viewMode, incognitoMode } = useWorkbench();
  const [profile, setProfile] = useState(loadProfile);
  const [saved, setSaved] = useState(false);
  const update = (key: keyof EnterpriseProfile, value: string | number | boolean | string[] | undefined) => {
    setSaved(false);
    setProfile((current) => ({ ...current, [key]: value } as EnterpriseProfile));
  };

  return (
    <main className="mx-auto w-full max-w-5xl space-y-7 px-4 py-8 md:px-6 md:py-10">
      <PageTitle
        eyebrow={viewMode === 'firm' ? 'Audited Entity Profile' : 'Enterprise Profile'}
        title={viewMode === 'firm' ? '被审计单位档案' : '企业画像'}
        description={
          viewMode === 'firm'
            ? '维护被审计单位行业、纳税人资格与高新认定信息，驱动分析性复核基准与本地自动脱敏代号映射。'
            : '企业画像用于行业基准、税种、优惠资格及风险模型的个性化计算。'
        }
        action={
          <Button
            className="gap-2 bg-brand hover:bg-brand/90"
            onClick={() => {
              saveProfile(profile);
              setDesensitizerContext(buildProfileDesensitizerContext(profile));
              setSaved(true);
            }}
          >
            <Save className="size-4" />
            {viewMode === 'firm' ? '保存被审计单位档案' : '保存企业画像'}
          </Button>
        }
      />

      <section className="grid gap-5 md:grid-cols-2">
        <SectionCard title="基础信息" icon={Building2}>
          <div className="space-y-4">
            {[['name', '企业名称', 'text'], ['region', '所在地区', 'text'], ['foundedYear', '成立年份', 'number'], ['employeeCount', '员工数量', 'number']].map(([key, label, type]) => (
              <div key={key}>
                <Label>{label}</Label>
                <Input className="mt-2" type={type} value={profile[key as keyof EnterpriseProfile] as string | number} onChange={(event) => update(key as keyof EnterpriseProfile, type === 'number' ? Number(event.target.value) : event.target.value)} />
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="经营与税务信息" icon={Store}>
          <div className="space-y-4">
            <div>
              <Label>所属行业</Label>
              <select className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={profile.industry} onChange={(e) => update('industry', e.target.value as Industry)}>
                {(Object.keys(INDUSTRY_LABEL) as Industry[]).map((key) => <option key={key} value={key}>{INDUSTRY_LABEL[key]}</option>)}
              </select>
            </div>
            <div>
              <Label>纳税人类型</Label>
              <select className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={profile.taxpayerType} onChange={(e) => update('taxpayerType', e.target.value as TaxpayerType)}>
                <option value="general">一般纳税人</option>
                <option value="small-scale">小规模纳税人</option>
              </select>
            </div>
            <div>
              <Label>年营业收入（元）</Label>
              <Input className="mt-2" type="number" value={profile.annualRevenue} onChange={(event) => update('annualRevenue', Number(event.target.value))} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
              <div>
                <Label htmlFor="high-tech-enterprise-switch" className="cursor-pointer text-sm font-medium text-slate-800">
                  高新技术企业资质
                </Label>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  开启后按已具备高新资质评估研发费用优惠（不再触发研发优惠可能漏享提示）
                </p>
              </div>
              <Switch
                id="high-tech-enterprise-switch"
                aria-label="高新技术企业资质"
                checked={Boolean(profile.isHighTechEnterprise)}
                onCheckedChange={(checked) => update('isHighTechEnterprise', checked)}
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
              <div>
                <Label htmlFor="gov-subsidy-switch" className="cursor-pointer text-sm font-medium text-slate-800">
                  涉及政府财政补贴 / 科研专项资金
                </Label>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  严格法律边界：仅开启时触发《中华人民共和国审计法》专项资金独立核算提示，不与普通民企常规社会审计混用
                </p>
              </div>
              <Switch
                id="gov-subsidy-switch"
                aria-label="涉及政府财政补贴或科研专项资金"
                checked={Boolean(profile.hasGovSubsidy)}
                onCheckedChange={(checked) => update('hasGovSubsidy', checked)}
              />
            </div>
            <div className="rounded-xl bg-brand-soft px-4 py-3 text-xs leading-5 text-slate-600">
              <p className="font-medium text-brand">主要税种</p>
              <p className="mt-1">{profile.mainTaxes.join('、')}</p>
            </div>
          </div>
        </SectionCard>
      </section>

      {saved && (
        <p className="text-sm text-emerald-600">
          {incognitoMode
            ? '已保存至当前浏览器无痕内存（未写入 localStorage），将用于本次审阅检测。'
            : '已保存到本地存储，将用于下一次风险检测。'}
        </p>
      )}
    </main>
  );
}
