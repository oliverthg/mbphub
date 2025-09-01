import React, { useEffect, useMemo, useRef, useState } from "react";
// MBP HUB — Micro SaaS de calculadora de marketplace + lista de títulos
// ✅ Single-file React component (TailwindCSS)
// ✅ Persistência local (localStorage)
// ✅ Dark mode
// ✅ Presets de marketplaces (editáveis)
// ✅ Cópia rápida de títulos (com fallback seguro)
// ✅ Exportação CSV
// ✅ Sugestão de preço por margem-alvo + preço de break-even
// ✅ "Testes" embutidos para validar cálculos

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const PCT = (v:number) => `${(v * 100).toFixed(2)}%`;

// ---- Tipagens simples ----
interface Fees {
  commissionPct: number; // % sobre o preço de venda
  commissionFixed: number; // R$ fixo por pedido
  paymentPct: number; // % do gateway
  paymentFixed: number; // R$ fixo do gateway
  taxesPct: number; // % de tributos estimados (ISS/Simples/ICMS etc.)
}

interface MarketplacePreset extends Fees { name: string }

interface CalcInput extends Fees {
  productName: string;
  supplierCost: number; // custo do fornecedor
  salePrice: number; // preço de venda
  shippingCost: number; // subsídio de frete/logística
  packagingCost: number; // embalagem/operacional
  adsCost: number; // tráfego por pedido
  otherCost: number; // outros
  marginTarget: number; // margem alvo (0-1)
  marketplace: string; // nome do preset aplicado
}

interface ProductItem {
  id: string;
  title: string;
  marketplace?: string;
  status: "Pendente" | "Listado" | "Pausado";
  createdAt: number;
}

const DEFAULT_PRESETS: MarketplacePreset[] = [
  { name: "Mercado Livre", commissionPct: 0.16, commissionFixed: 0, paymentPct: 0.00, paymentFixed: 0.00, taxesPct: 0.00 },
  { name: "Shopee", commissionPct: 0.14, commissionFixed: 0, paymentPct: 0.00, paymentFixed: 0.00, taxesPct: 0.00 },
  { name: "Magalu", commissionPct: 0.16, commissionFixed: 0, paymentPct: 0.00, paymentFixed: 0.00, taxesPct: 0.00 },
  { name: "Amazon", commissionPct: 0.15, commissionFixed: 0, paymentPct: 0.00, paymentFixed: 0.00, taxesPct: 0.00 },
  { name: "Americanas", commissionPct: 0.16, commissionFixed: 0, paymentPct: 0.00, paymentFixed: 0.00, taxesPct: 0.00 },
  { name: "Casas Bahia/Ponto", commissionPct: 0.16, commissionFixed: 0, paymentPct: 0.00, paymentFixed: 0.00, taxesPct: 0.00 },
];

const DEFAULT_INPUT: CalcInput = {
  productName: "",
  supplierCost: 50,
  salePrice: 100,
  commissionPct: 0.16,
  commissionFixed: 0,
  paymentPct: 0.00,
  paymentFixed: 0.00,
  taxesPct: 0.00,
  shippingCost: 0,
  packagingCost: 0,
  adsCost: 0,
  otherCost: 0,
  marginTarget: 0.20,
  marketplace: "Mercado Livre",
};

// ---- Helpers ----
const ls = {
  get<T>(key: string, fallback: T): T {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
  },
  set<T>(key: string, value: T) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }
};

function inputNumber(v: any, min = 0) {
  const n = Number(v);
  return isFinite(n) ? Math.max(min, n) : 0;
}

function uid() { return Math.random().toString(36).slice(2, 10); }

// ---- Cálculos centrais ----
function compute(calc: CalcInput) {
  const { salePrice: P, commissionPct: c, paymentPct: p, taxesPct: t, commissionFixed: cf, paymentFixed: pf, supplierCost: s, shippingCost, packagingCost, adsCost, otherCost } = calc;
  const fixedFees = cf + pf;
  const percentFees = c + p + t;
  const variableFees = P * percentFees;
  const totalFees = variableFees + fixedFees;
  const operationalCosts = s + shippingCost + packagingCost + adsCost + otherCost;
  const netReceivable = P - totalFees;
  const profit = netReceivable - operationalCosts;
  const margin = P > 0 ? profit / P : 0;
  const roiOnCost = s > 0 ? profit / s : 0;
  const breakEvenPrice = (fixedFees + operationalCosts) / Math.max(1e-9, (1 - percentFees)); // margem zero
  const suggestedPriceForTarget = (() => {
    const m = calc.marginTarget; // margem desejada
    const denom = (1 - percentFees) - m;
    if (denom <= 0) return NaN; // impossível atingir margem desejada com esses parâmetros
    return (fixedFees + operationalCosts) / denom;
  })();

  return {
    fixedFees, percentFees, variableFees, totalFees, operationalCosts,
    netReceivable, profit, margin, roiOnCost, breakEvenPrice, suggestedPriceForTarget
  };
}

// ---- Util de cópia com fallback ----
async function safeCopy(text: string): Promise<boolean> {
  // 1) Tenta Clipboard API (requer gesto do usuário + permissões)
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) { /* continua para fallback */ }

  // 2) Fallback legacy: textarea escondida + execCommand('copy')
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) return true;
  } catch (_) { /* continua para manual */ }

  // 3) Falhou: será necessário copiar manualmente (Ctrl/Cmd+C)
  return false;
}

// ---- Componentes de UI simples ----
const Section: React.FC<{title: string; right?: React.ReactNode}> = ({ title, right, children }) => (
  <section className="bg-white/70 dark:bg-zinc-900/60 rounded-2xl shadow-sm border border-zinc-200 dark:border-zinc-800 p-5">
    <div className="flex items-center justify-between mb-4">
      <h2 className="text-lg font-semibold text-zinc-800 dark:text-zinc-100">{title}</h2>
      {right}
    </div>
    {children}
  </section>
);

const Field: React.FC<{label: string, hint?: string, value?: any, onChange?: (v:any)=>void, step?: string, min?: number, type?: "number"|"text"|"select", options?: string[]}> = ({ label, hint, value, onChange, step="0.01", min=0, type="number", options }) => (
  <label className="text-sm text-zinc-700 dark:text-zinc-200 flex flex-col gap-1">
    <span className="flex items-center justify-between">
      <span>{label}</span>
      {hint && <span className="text-xs text-zinc-500 dark:text-zinc-400">{hint}</span>}
    </span>
    {type === "select" ? (
      <select className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-400" value={value}
        onChange={(e)=>onChange?.(e.target.value)}>
        {options?.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    ) : type === "text" ? (
      <input className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-400" value={value}
        onChange={(e)=>onChange?.(e.target.value)} />
    ) : (
      <input type="number" step={step} min={min} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-400" value={value}
        onChange={(e)=>onChange?.(inputNumber(e.target.value, min))} />
    )}
  </label>
);

const Pill: React.FC<{children: React.ReactNode}> = ({ children }) => (
  <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300">{children}</span>
)

// ---- App principal ----
export default function MBPHub() {
  const [theme, setTheme] = useState<string>(()=> ls.get("mbphub-theme", "light"));
  useEffect(()=>{ document.documentElement.classList.toggle("dark", theme === "dark"); ls.set("mbphub-theme", theme); }, [theme]);

  const [presets, setPresets] = useState<MarketplacePreset[]>(()=> ls.get("mbphub-presets", DEFAULT_PRESETS));
  useEffect(()=> ls.set("mbphub-presets", presets), [presets]);

  const [calc, setCalc] = useState<CalcInput>(()=> {
    const saved = ls.get<CalcInput | null>("mbphub-calc", null);
    return saved ?? { ...DEFAULT_INPUT };
  });
  useEffect(()=> ls.set("mbphub-calc", calc), [calc]);

  const [products, setProducts] = useState<ProductItem[]>(()=> ls.get("mbphub-products", [] as ProductItem[]));
  useEffect(()=> ls.set("mbphub-products", products), [products]);

  // Toast simples
  const [toast, setToast] = useState<{msg: string; type: 'ok'|'err'} | null>(null);
  function showToast(msg: string, type: 'ok'|'err' = 'ok') {
    setToast({ msg, type });
    window.clearTimeout((showToast as any)._t);
    (showToast as any)._t = window.setTimeout(()=> setToast(null), 2000);
  }

  // Modal para cópia manual quando permissões bloquearem
  const [copyModalText, setCopyModalText] = useState<string | null>(null);
  const copyModalRef = useRef<HTMLTextAreaElement | null>(null);

  // Aplicar preset quando marketplace mudar
  useEffect(()=>{
    const preset = presets.find(p => p.name === calc.marketplace);
    if (preset) {
      setCalc(v => ({ ...v, commissionPct: preset.commissionPct, commissionFixed: preset.commissionFixed, paymentPct: preset.paymentPct, paymentFixed: preset.paymentFixed, taxesPct: preset.taxesPct }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calc.marketplace]);

  const result = useMemo(()=> compute(calc), [calc]);

  function addProduct(title: string) {
    const item: ProductItem = { id: uid(), title: title.trim(), marketplace: calc.marketplace, status: "Pendente", createdAt: Date.now() };
    setProducts(prev => [item, ...prev]);
  }

  async function handleCopy(text: string) {
    // Chamado SOMENTE em resposta a clique do usuário
    const ok = await safeCopy(text);
    if (ok) {
      showToast('Copiado!');
    } else {
      setCopyModalText(text);
      showToast('Permissão de área de transferência bloqueada. Copie manualmente.', 'err');
    }
  }

  function exportCSV() {
    const header = ["id","title","marketplace","status","createdAt"];
    const rows = products.map(p => [p.id, p.title.replaceAll('"','""'), p.marketplace ?? "", p.status, new Date(p.createdAt).toISOString()]);
    const csv = [header.join(","), ...rows.map(r => r.map(v => `"${String(v)}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `mbp-hub-titulos-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  const [newTitle, setNewTitle] = useState("");
  const [query, setQuery] = useState("");
  const filtered = useMemo(()=> products.filter(p => p.title.toLowerCase().includes(query.toLowerCase())), [products, query]);

  // ---- Testes simples (cálculo & copia) ----
  const [testLog, setTestLog] = useState<string[]>([]);
  function runTests() {
    const logs: string[] = [];
    function assertNear(name: string, a: number, b: number, tol = 1e-6) {
      const ok = Math.abs(a - b) <= tol;
      logs.push(`${ok ? '✅' : '❌'} ${name}: esperado ${b}, obtido ${a}`);
    }

    // Teste 1: break-even gera lucro 0
    {
      const base: CalcInput = { ...DEFAULT_INPUT, supplierCost: 50, salePrice: 0, commissionPct: 0.1, paymentPct: 0.02, taxesPct: 0.03, commissionFixed: 2, paymentFixed: 1, shippingCost: 5, packagingCost: 2, adsCost: 3, otherCost: 0, marginTarget: 0.2, productName: "Teste", marketplace: "Mercado Livre" };
      const r0 = compute({ ...base, salePrice: 100 }); // só para obter percentuais e custos
      const be = r0.breakEvenPrice;
      const r1 = compute({ ...base, salePrice: be });
      assertNear('Lucro no break-even', Number(r1.profit.toFixed(6)), 0);
    }

    // Teste 2: preço sugerido por margem alvo produz margem próxima da meta
    {
      const base: CalcInput = { ...DEFAULT_INPUT, supplierCost: 40, salePrice: 0, commissionPct: 0.12, paymentPct: 0.02, taxesPct: 0.04, commissionFixed: 1, paymentFixed: 0.5, shippingCost: 4, packagingCost: 1.5, adsCost: 2.5, otherCost: 0.5, marginTarget: 0.25, productName: "Teste2", marketplace: "Shopee" };
      const r0 = compute({ ...base, salePrice: 100 });
      const sp = r0.suggestedPriceForTarget;
      const r1 = compute({ ...base, salePrice: sp });
      assertNear('Margem alcançada', Number(r1.margin.toFixed(4)), Number(base.marginTarget.toFixed(4)), 1e-3);
    }

    // Teste 3: função de cópia resolve (não precisa ler da área de transferência)
    // Nota: ambientes com política de permissão podem retornar false; o importante é não quebrar.
    logs.push('ℹ️ Teste de cópia: chame manualmente o botão "Copiar" em um item para validar sem erro.');

    setTestLog(logs);
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-zinc-50 dark:from-zinc-950 dark:to-black text-zinc-900 dark:text-zinc-100">
      <header className="sticky top-0 z-30 backdrop-blur bg-white/70 dark:bg-black/40 border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center text-white font-bold">M</div>
          <div>
            <h1 className="text-xl font-bold">MBP HUB</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 -mt-0.5">Calculadora de Marketplace + Lista de Títulos</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={()=> setTheme(t => t === "dark" ? "light" : "dark")} className="px-3 py-1.5 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-900">{theme === "dark" ? "☀️ Claro" : "🌙 Escuro"}</button>
            <button onClick={exportCSV} className="px-3 py-1.5 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-900">Exportar CSV</button>
            <button onClick={runTests} className="px-3 py-1.5 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-900">Executar testes</button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Coluna da calculadora (2/3) */}
        <div className="lg:col-span-2 space-y-6">
          <Section title="Calculadora de Marketplace" right={<Pill>Presets editáveis</Pill>}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field type="select" label="Marketplace" value={calc.marketplace} options={presets.map(p=>p.name)} onChange={(v)=> setCalc(c=>({...c, marketplace: v}))} />
              <Field type="text" label="Nome do produto (opcional)" value={calc.productName} onChange={(v)=> setCalc(c=>({...c, productName: v}))} />
              <Field label="Preço de venda (R$)" value={calc.salePrice} onChange={(v)=> setCalc(c=>({...c, salePrice: v}))} />

              <Field label="Custo do fornecedor (R$)" value={calc.supplierCost} onChange={(v)=> setCalc(c=>({...c, supplierCost: v}))} />
              <Field label="Frete/Logística (R$)" value={calc.shippingCost} onChange={(v)=> setCalc(c=>({...c, shippingCost: v}))} />
              <Field label="Embalagem/Operacional (R$)" value={calc.packagingCost} onChange={(v)=> setCalc(c=>({...c, packagingCost: v}))} />

              <Field label="Tráfego por pedido (R$)" value={calc.adsCost} onChange={(v)=> setCalc(c=>({...c, adsCost: v}))} />
              <Field label="Outros custos (R$)" value={calc.otherCost} onChange={(v)=> setCalc(c=>({...c, otherCost: v}))} />
              <Field label="Margem alvo (%)" hint="Para sugestão de preço" value={Math.round(calc.marginTarget*100*100)/100} onChange={(v)=> setCalc(c=>({...c, marginTarget: v/100}))} />

              <Field label="Comissão do marketplace (%)" value={Math.round(calc.commissionPct*100*100)/100} onChange={(v)=> setCalc(c=>({...c, commissionPct: v/100}))} />
              <Field label="Comissão fixa (R$)" value={calc.commissionFixed} onChange={(v)=> setCalc(c=>({...c, commissionFixed: v}))} />
              <Field label="Gateway de pagamento (%)" value={Math.round(calc.paymentPct*100*100)/100} onChange={(v)=> setCalc(c=>({...c, paymentPct: v/100}))} />

              <Field label="Gateway fixo (R$)" value={calc.paymentFixed} onChange={(v)=> setCalc(c=>({...c, paymentFixed: v}))} />
              <Field label="Tributos estimados (%)" hint="Simples/ISS/ICMS…" value={Math.round(calc.taxesPct*100*100)/100} onChange={(v)=> setCalc(c=>({...c, taxesPct: v/100}))} />
            </div>

            {/* Resultados */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-500">Recebível líquido</div>
                <div className="text-2xl font-bold">{BRL.format(result.netReceivable)}</div>
                <div className="text-xs text-zinc-500">{BRL.format(calc.salePrice)} − taxas ({PCT(result.percentFees)}) − fixas ({BRL.format(result.fixedFees)})</div>
              </div>
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-500">Lucro real</div>
                <div className={`text-2xl font-bold ${result.profit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{BRL.format(result.profit)}</div>
                <div className="text-xs text-zinc-500">Margem: <b>{PCT(result.margin)}</b> • ROI sobre custo: <b>{PCT(result.roiOnCost)}</b></div>
              </div>
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-500">Taxas e custos</div>
                <div className="text-2xl font-bold">{BRL.format(result.totalFees + result.operationalCosts)}</div>
                <div className="text-xs text-zinc-500">Taxas: {BRL.format(result.totalFees)} • Operação: {BRL.format(result.operationalCosts)}</div>
              </div>
            </div>

            {/* Sugestões de preço */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
                <div className="text-xs text-amber-700 dark:text-amber-300">Preço sugerido p/ margem alvo</div>
                <div className="text-2xl font-bold text-amber-700 dark:text-amber-300">{isNaN(result.suggestedPriceForTarget) ? "—" : BRL.format(result.suggestedPriceForTarget)}</div>
                <div className="text-xs text-amber-700/80 dark:text-amber-300/80">Margem alvo: {PCT(calc.marginTarget)} • Fórmula: (fixos + custos) / ((1 − %taxas) − margem)</div>
              </div>
              <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
                <div className="text-xs text-sky-700 dark:text-sky-300">Preço de break-even (margem 0%)</div>
                <div className="text-2xl font-bold text-sky-700 dark:text-sky-300">{BRL.format(result.breakEvenPrice)}</div>
                <div className="text-xs text-sky-700/80 dark:text-sky-300/80">Abaixo disso você perde dinheiro.</div>
              </div>
            </div>
          </Section>

          <Section title="Presets dos Marketplaces">
            <div className="overflow-x-auto -mx-2 md:mx-0">
              <table className="min-w-full text-sm">
                <thead className="text-left text-zinc-500">
                  <tr>
                    <th className="py-2 pe-4">Nome</th>
                    <th className="py-2 pe-4">Comissão %</th>
                    <th className="py-2 pe-4">Comissão fixa</th>
                    <th className="py-2 pe-4">Gateway %</th>
                    <th className="py-2 pe-4">Gateway fixo</th>
                    <th className="py-2 pe-4">Tributos %</th>
                    <th className="py-2 pe-4"></th>
                  </tr>
                </thead>
                <tbody>
                  {presets.map((p, idx) => (
                    <tr key={p.name} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="py-2 pe-4">
                        <input className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2 py-1 w-full" value={p.name} onChange={e=>{
                          const v = e.target.value; setPresets(arr => arr.map((x,i)=> i===idx?{...x,name:v}:x));
                        }} />
                      </td>
                      {(["commissionPct","commissionFixed","paymentPct","paymentFixed","taxesPct"] as (keyof Fees)[]).map((k) => (
                        <td key={String(k)} className="py-2 pe-4">
                          <input type="number" step="0.01" className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2 py-1 w-full" value={k.includes("Pct") ? (presets[idx][k] as number) * 100 : (presets[idx][k] as number)} onChange={e=>{
                            const raw = inputNumber(e.target.value);
                            const val = k.includes("Pct") ? raw/100 : raw;
                            setPresets(arr => arr.map((x,i)=> i===idx?{...x,[k]:val}:x));
                          }} />
                        </td>
                      ))}
                      <td className="py-2 pe-4">
                        <button onClick={()=> setPresets(arr => arr.filter((_,i)=> i!==idx))} className="text-rose-600 hover:underline">Remover</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={()=> setPresets(arr => [...arr, { name: "Novo Marketplace", commissionPct: 0.10, commissionFixed: 0, paymentPct: 0, paymentFixed: 0, taxesPct: 0 }])} className="px-3 py-1.5 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-900">Adicionar preset</button>
              <button onClick={()=> setPresets(DEFAULT_PRESETS)} className="px-3 py-1.5 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-900">Restaurar padrões</button>
            </div>
            <p className="text-xs text-zinc-500 mt-2">As porcentagens são meramente ilustrativas — atualize conforme seu contrato real com cada marketplace.</p>
          </Section>
        </div>

        {/* Coluna da Lista de Títulos */}
        <div className="space-y-6">
          <Section title="Lista de Títulos (Produtos Novos)" right={<Pill>{products.length} itens</Pill>}>
            <div className="flex gap-2 mb-3">
              <input className="flex-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2" placeholder="Digite o título e tecle Enter…" value={newTitle} onChange={e=> setNewTitle(e.target.value)} onKeyDown={(e)=> { if (e.key==='Enter' && newTitle.trim()) { addProduct(newTitle); setNewTitle(""); } }} />
              <button onClick={()=>{ if(newTitle.trim()){ addProduct(newTitle); setNewTitle(""); } }} className="px-3 py-2 rounded-xl bg-orange-600 text-white hover:bg-orange-700">Adicionar</button>
            </div>
            <div className="flex items-center gap-2 mb-3">
              <input className="flex-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2" placeholder="Pesquisar título…" value={query} onChange={e=> setQuery(e.target.value)} />
              <button onClick={()=> setProducts([])} className="px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-900">Limpar tudo</button>
            </div>
            <ul className="space-y-2 max-h-[520px] overflow-auto pr-1">
              {filtered.map(item => (
                <li key={item.id} className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="flex gap-2 items-start">
                    <div className="flex-1">
                      <div className="text-sm font-medium leading-snug">{item.title}</div>
                      <div className="text-xs text-zinc-500 mt-1 flex gap-2 flex-wrap">
                        <Pill>{item.marketplace ?? "—"}</Pill>
                        <Pill>{item.status}</Pill>
                        <span className="text-zinc-400">{new Date(item.createdAt).toLocaleString('pt-BR')}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={()=> handleCopy(item.title)} className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100/60 dark:hover:bg-zinc-800">Copiar</button>
                      <select value={item.status} onChange={e=> setProducts(arr => arr.map(p => p.id===item.id?{...p, status: e.target.value as ProductItem["status"]}:p))} className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                        <option>Pendente</option>
                        <option>Listado</option>
                        <option>Pausado</option>
                      </select>
                      <button onClick={()=> setProducts(arr => arr.filter(p => p.id !== item.id))} className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-rose-50 dark:hover:bg-rose-950 text-rose-600">Excluir</button>
                    </div>
                  </div>
                </li>
              ))}
              {filtered.length === 0 && (
                <li className="text-sm text-zinc-500 text-center py-6">Nenhum item. Adicione títulos acima.</li>
              )}
            </ul>
            <p className="text-xs text-zinc-500 mt-3">Dica: use títulos com palavras-chave fortes, benefícios e especificações (marca, modelo, variações).</p>

            {/* Log de testes (se executados) */}
            {testLog.length > 0 && (
              <div className="mt-4 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
                {testLog.map((l,i)=> <div key={i}>{l}</div>)}
              </div>
            )}
          </Section>

          <Section title="Como usar (resumo)">
            <ol className="list-decimal list-inside text-sm space-y-2 text-zinc-700 dark:text-zinc-200">
              <li>Escolha o marketplace (ou edite os presets com suas taxas reais).</li>
              <li>Preencha preço de venda, custos operacionais e custo do fornecedor.</li>
              <li>Veja instantaneamente o <b>lucro real</b>, <b>margem</b> e <b>recebível líquido</b>.</li>
              <li>Ajuste a <b>margem alvo</b> para receber um <b>preço sugerido</b> e o preço de <b>break-even</b>.</li>
              <li>Adicione títulos no painel de "Produtos Novos" e use o botão <b>Copiar</b> para colar no marketplace.</li>
            </ol>
            <p className="text-xs text-zinc-500 mt-2">Todos os dados ficam somente no seu navegador (localStorage). Para multiusuário, conecte um banco (ex.: Supabase).</p>
          </Section>
        </div>
      </main>

      {/* Toast */}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-50">
        {toast && (
          <div className={`px-4 py-2 rounded-xl shadow border ${toast.type==='ok' ? 'bg-emerald-600/90 text-white border-emerald-700' : 'bg-rose-600/90 text-white border-rose-700'}`}>
            {toast.msg}
          </div>
        )}
      </div>

      {/* Modal de cópia manual */}
      {copyModalText !== null && (
        <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
            <h3 className="text-lg font-semibold mb-2">Copiar manualmente</h3>
            <p className="text-sm text-zinc-500 mb-3">Parece que o navegador bloqueou o acesso à área de transferência. Selecione o texto abaixo e pressione <b>Ctrl/⌘ + C</b>.</p>
            <textarea ref={copyModalRef} readOnly className="w-full h-36 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-2 text-sm" defaultValue={copyModalText || ''} />
            <div className="mt-3 flex gap-2 justify-end">
              <button onClick={()=>{ copyModalRef.current?.focus(); copyModalRef.current?.select(); }} className="px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800">Selecionar texto</button>
              <button onClick={()=> setCopyModalText(null)} className="px-3 py-2 rounded-xl bg-orange-600 text-white hover:bg-orange-700">Fechar</button>
            </div>
          </div>
        </div>
      )}

      <footer className="max-w-6xl mx-auto px-4 pb-10 text-xs text-zinc-500">
        <div className="border-t border-zinc-200 dark:border-zinc-800 pt-4 flex flex-wrap items-center gap-2 justify-between">
          <span>© {new Date().getFullYear()} MBP HUB • Micro SaaS simples e completo</span>
          <span>Feito com React + Tailwind • Design minimalista</span>
        </div>
      </footer>
    </div>
  );
}
