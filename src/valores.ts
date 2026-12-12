// A API devolve valores monetários como texto no formato brasileiro ("1.234.567,89").
const NUMERO_BR = /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/;

export function paraNumero(valor: unknown): number | null {
  if (typeof valor === "number") return valor;
  if (typeof valor !== "string") return null;
  const v = valor.trim();
  if (!NUMERO_BR.test(v)) return null;
  return Number(v.replace(/\./g, "").replace(",", "."));
}

/** Converte, em profundidade, campos cujo nome começa com "valor" de texto BR para número. */
export function converterValores<T>(dado: T): T {
  if (Array.isArray(dado)) return dado.map(converterValores) as T;
  if (dado && typeof dado === "object") {
    const saida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dado)) {
      if (/^valor/i.test(k)) {
        const n = paraNumero(v);
        saida[k] = n ?? v;
      } else {
        saida[k] = converterValores(v);
      }
    }
    return saida as T;
  }
  return dado;
}
