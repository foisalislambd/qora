/** Tiny Prometheus text-format registry (counters + gauges). */
export class Metrics {
  private counters = new Map<string, { help: string; values: Map<string, number> }>()
  private gauges = new Map<string, { help: string; fn: () => number | Promise<number> }>()

  counter(name: string, help: string) {
    const c = { help, values: new Map<string, number>() }
    this.counters.set(name, c)
    return (labels: Record<string, string> = {}, by = 1) => {
      const key = Object.entries(labels)
        .map(([k, v]) => `${k}="${v.replace(/"/g, '\\"')}"`)
        .join(',')
      c.values.set(key, (c.values.get(key) ?? 0) + by)
    }
  }

  gauge(name: string, help: string, fn: () => number | Promise<number>) {
    this.gauges.set(name, { help, fn })
  }

  get(name: string, labels = ''): number {
    return this.counters.get(name)?.values.get(labels) ?? 0
  }

  async render(): Promise<string> {
    const out: string[] = []
    for (const [name, c] of this.counters) {
      out.push(`# HELP ${name} ${c.help}`, `# TYPE ${name} counter`)
      if (!c.values.size) out.push(`${name} 0`)
      for (const [k, v] of c.values) out.push(`${name}${k ? `{${k}}` : ''} ${v}`)
    }
    for (const [name, g] of this.gauges) {
      out.push(`# HELP ${name} ${g.help}`, `# TYPE ${name} gauge`, `${name} ${await g.fn()}`)
    }
    return out.join('\n') + '\n'
  }
}
