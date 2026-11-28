import { Button } from "@/components/ui/button";
import { compareStorageCapacity, displayVariantOption, normalizeOption, type Variant } from "@/lib/variants";

export function ColorSwatch({ name, hex, className = "size-6" }: { name: string; hex?: string | null; className?: string }) {
  const preset = /^(black|white|blue|red|pink|green|gray|grey|silver|gold|orange|purple|tan|graphite|yellow gold|rose gold)$/.test(normalizeOption(name));
  return <span aria-hidden="true" data-color={normalizeOption(name)} className={`variant-swatch block shrink-0 rounded-full border border-border bg-muted ${className}`} style={hex && /^#[\da-f]{6}$/i.test(hex) ? { backgroundColor: hex } : undefined}>{!hex && !preset && <span className="grid h-full place-items-center text-[10px] text-foreground">{name.slice(0, 1)}</span>}</span>;
}

export function VariantOptions({ variants, colorEnabled, storageEnabled, color, storage, onColor, onStorage }: {
  variants: Variant[]; colorEnabled: boolean; storageEnabled: boolean; color: string | null; storage: string | null;
  onColor: (color: string | null) => void; onStorage: (storage: string | null) => void;
}) {
  const colors = [...new Map(variants.filter(v => v.active && v.color_name).map(v => [normalizeOption(v.color_name), v])).values()];
  const storages = [...new Map(variants.filter(v => v.active && v.storage).map(v => [normalizeOption(v.storage), v.storage!])).values()].sort(compareStorageCapacity);
  const hasSelection = !!(color || storage);
  const clearBtn = hasSelection ? (
    <button
      type="button"
      onClick={() => { onColor(null); onStorage(null); }}
      className="text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
    >
      Clear selection
    </button>
  ) : null;

  const colorItems = colorEnabled ? colors.map(v => {
    const configured = variants.some(x => x.active && normalizeOption(x.color_name) === normalizeOption(v.color_name) && (!storage || normalizeOption(x.storage) === normalizeOption(storage)));
    const available = configured && variants.some(x => x.active && normalizeOption(x.color_name) === normalizeOption(v.color_name) && (!storage || normalizeOption(x.storage) === normalizeOption(storage)) && x.stock > 0);
    return { v, configured, available, selected: normalizeOption(color) === normalizeOption(v.color_name), label: displayVariantOption(v.color_name) };
  }) : [];

  const storageItems = storageEnabled ? storages.map(s => {
    const configured = variants.some(v => v.active && normalizeOption(v.storage) === normalizeOption(s) && (!color || normalizeOption(v.color_name) === normalizeOption(color)));
    const available = configured && variants.some(v => v.active && normalizeOption(v.storage) === normalizeOption(s) && (!color || normalizeOption(v.color_name) === normalizeOption(color)) && v.stock > 0);
    return { s, configured, available, selected: normalizeOption(storage) === normalizeOption(s), label: displayVariantOption(s) };
  }) : [];

  const hasUnavailableOption = colorItems.some(i => i.configured && !i.available) || storageItems.some(i => i.configured && !i.available);

  return <div className="mt-3 space-y-2.5">
    {colorEnabled && <fieldset>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <legend className="text-xs font-semibold text-foreground sm:text-sm">Color{color ? `: ${displayVariantOption(color)}` : " — select"}</legend>
        {clearBtn}
      </div>
      <div className="flex flex-wrap gap-1.5">{colorItems.map(({ v, configured, available, selected, label }) => {
        const status = configured && !available ? " — Confirm availability" : "";
        return <Button key={v.id} type="button" variant="outline" size="icon" disabled={!configured} title={`${label}${status}`} aria-label={`Color ${label}${status}`} aria-pressed={selected} className={`size-8 rounded-full p-1 ${selected ? "ring-2 ring-primary ring-offset-2" : ""} ${configured && !available ? "border-dashed opacity-80" : ""}`} onClick={() => onColor(selected ? null : v.color_name)}><ColorSwatch name={label} hex={v.color_hex} className="size-5" /></Button>;
      })}</div>
    </fieldset>}
    {storageEnabled && <fieldset>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <legend className="text-xs font-semibold text-foreground sm:text-sm">Storage{storage ? `: ${displayVariantOption(storage)}` : " — select"}</legend>
        {!colorEnabled && clearBtn}
      </div>
      <div className="flex flex-wrap gap-1.5">{storageItems.map(({ s, configured, available, selected, label }) => {
        const status = configured && !available ? " — Confirm availability" : "";
        return <Button key={s} type="button" variant={selected ? "default" : "outline"} size="sm" disabled={!configured} title={`${label}${status}`} aria-label={`${label}${status}`} aria-pressed={selected} className={`h-8 rounded-full px-3 text-xs ${configured && !available ? "border-dashed" : ""}`} onClick={() => onStorage(storage === s ? null : s)}>{label}</Button>;
      })}</div>
    </fieldset>}
    {hasUnavailableOption && (
      <p className="text-[11px] text-muted-foreground">Dashed options require confirming availability with the store.</p>
    )}
  </div>;
}