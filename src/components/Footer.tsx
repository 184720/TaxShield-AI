import { ShieldCheck } from 'lucide-react';
import { useWorkbench } from '@/modules/workbench/workbench-context';

export default function Footer() {
  const { viewMode } = useWorkbench();

  return (
    <footer className="mt-4 w-full border-t border-slate-200/70 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-7 md:px-6">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          {/* 品牌与定位 */}
          <div className="flex items-start gap-3">
            <span className="ts-gradient-brand flex size-9 shrink-0 items-center justify-center rounded-xl text-white">
              <ShieldCheck className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-slate-900">
                税智盾 <span className="ts-tabular text-brand">TaxShield AI</span>
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {viewMode === 'firm'
                  ? '会计师事务所涉税审阅与底稿辅助工作台 · 勾稽差异由确定性规则引擎计算，AI 仅在本地脱敏后辅助底稿整理'
                  : '面向中小企业的 AI 税务健康自检系统 · 风险判定由规则引擎完成，AI 负责通俗解释、政策溯源与整改清单'}
              </p>
            </div>
          </div>

          {/* 国内法律法规合规声明 */}
          <div className="max-w-lg space-y-1.5 text-left md:text-right">
            <p className="text-xs leading-5 text-slate-500">
              本系统严格遵循《中华人民共和国注册会计师法》《中国注册会计师职业道德守则》《中华人民共和国数据安全法》《中华人民共和国个人信息保护法》设计，输出结果仅供财税审阅与企业内部自查参考，不构成法定审计鉴证意见或税务机关认定结论。
            </p>
            <p className="text-[11px] leading-5 text-slate-400">
              客户敏感标识默认本地脱敏且原始台账明细行不出端 · 政策依据均来自本地中国现行财税法规库
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="ts-tabular text-[11px] text-slate-400">
            © {new Date().getFullYear()} 税智盾 TaxShield AI · 中国国际大学生创新大赛「人工智能+」参赛项目
          </p>
          <p className="text-[11px] text-slate-400">本地保密优先 · 助力事务所高效审阅与中小企业合规经营</p>
        </div>
      </div>
    </footer>
  );
}
