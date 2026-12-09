// SVG charts, computed in the components like a small charting library would.

import { linearScale, niceTicks } from '@/lib/stats';

interface Series {
    label: string;
    values: number[];
    color: string;
    area?: boolean;
    dashed?: boolean;
}

interface LineChartProps {
    labels: string[];
    series: Series[];
    formatValue: (value: number) => string;
    height?: number;
}

export function LineChart({ labels, series, formatValue, height = 260 }: LineChartProps) {
    const width = 720;
    const padding = { top: 16, right: 16, bottom: 28, left: 64 };
    const all = series.flatMap((s) => s.values);
    const ticks = niceTicks(0, Math.max(...all), 5);
    const x = linearScale([0, labels.length - 1], [padding.left, width - padding.right]);
    const y = linearScale([0, ticks[ticks.length - 1]], [height - padding.bottom, padding.top]);
    const labelEvery = Math.ceil(labels.length / 8);

    const path = (values: number[]) =>
        values.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(value).toFixed(1)}`).join('');

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img">
            {ticks.map((tick) => (
                <g key={tick}>
                    <line
                        x1={padding.left}
                        x2={width - padding.right}
                        y1={y(tick)}
                        y2={y(tick)}
                        className="stroke-zinc-100"
                    />
                    <text x={padding.left - 8} y={y(tick) + 4} textAnchor="end" className="fill-zinc-400 text-[10px]">
                        {formatValue(tick)}
                    </text>
                </g>
            ))}
            {labels.map((label, i) =>
                i % labelEvery === 0 ? (
                    <text key={label} x={x(i)} y={height - 8} textAnchor="middle" className="fill-zinc-400 text-[10px]">
                        {label}
                    </text>
                ) : null,
            )}
            {series.map((s) => (
                <g key={s.label}>
                    {s.area && (
                        <path
                            d={`${path(s.values)}L${x(s.values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`}
                            fill={s.color}
                            fillOpacity={0.12}
                        />
                    )}
                    <path
                        d={path(s.values)}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={2}
                        strokeDasharray={s.dashed ? '4 4' : undefined}
                    />
                </g>
            ))}
        </svg>
    );
}

export function BarChart({ bars, color = '#18181b' }: { bars: { label: string; value: number }[]; color?: string }) {
    const width = 360;
    const height = 180;
    const max = Math.max(...bars.map((bar) => bar.value));
    const band = width / bars.length;
    const y = linearScale([0, max], [0, height - 24]);

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img">
            {bars.map((bar, i) => (
                <g key={bar.label}>
                    <rect
                        x={i * band + band * 0.15}
                        y={height - 20 - y(bar.value)}
                        width={band * 0.7}
                        height={y(bar.value)}
                        rx={3}
                        fill={color}
                        fillOpacity={0.35 + (0.65 * bar.value) / max}
                    />
                    <text x={i * band + band / 2} y={height - 4} textAnchor="middle" className="fill-zinc-500 text-[10px]">
                        {bar.label}
                    </text>
                </g>
            ))}
        </svg>
    );
}

export function Sparkline({ values, color = '#16a34a' }: { values: number[]; color?: string }) {
    const width = 96;
    const height = 28;
    const x = linearScale([0, values.length - 1], [1, width - 1]);
    const y = linearScale([Math.min(...values), Math.max(...values)], [height - 2, 2]);
    const d = values.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(value).toFixed(1)}`).join('');

    return (
        <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden>
            <path d={d} fill="none" stroke={color} strokeWidth={1.5} />
        </svg>
    );
}

export function Donut({ slices }: { slices: { label: string; value: number; color: string }[] }) {
    const total = slices.reduce((sum, slice) => sum + slice.value, 0);
    const radius = 60;
    const inner = 38;
    let angle = -Math.PI / 2;

    const arcs = slices.map((slice) => {
        const start = angle;
        const end = angle + (slice.value / total) * Math.PI * 2;
        angle = end;
        const large = end - start > Math.PI ? 1 : 0;
        const point = (r: number, a: number) => `${(70 + r * Math.cos(a)).toFixed(2)},${(70 + r * Math.sin(a)).toFixed(2)}`;

        return {
            ...slice,
            d: `M${point(radius, start)}A${radius},${radius} 0 ${large} 1 ${point(radius, end)}L${point(inner, end)}A${inner},${inner} 0 ${large} 0 ${point(inner, start)}Z`,
        };
    });

    return (
        <svg viewBox="0 0 140 140" className="size-36" role="img">
            {arcs.map((arc) => (
                <path key={arc.label} d={arc.d} fill={arc.color} />
            ))}
        </svg>
    );
}
