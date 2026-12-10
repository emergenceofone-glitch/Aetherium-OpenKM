import { NextResponse } from 'next/server';

const SAMPLE_CURRENT_DIESEL = 23.40;
const BASELINE_DIESEL = 21.50;
const SAMPLE_FUEL_INDEX = +(SAMPLE_CURRENT_DIESEL / BASELINE_DIESEL).toFixed(3);

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    is_sample_data: true,
    data_mode: 'reference_baseline',
    current_diesel: SAMPLE_CURRENT_DIESEL,
    baseline_diesel: BASELINE_DIESEL,
    fuel_index: SAMPLE_FUEL_INDEX,
    currency: 'ZAR',
    unit: 'ZAR/L',
    source: 'Reference Baseline (Sample DMRE Cape Coastal Diesel Figure — Not a Live Feed)',
    reference_date: '2025-02-05',
    disclaimer:
      'Static reference baseline for modeling only. Adjust the fuel slider manually if you need current pump pricing.',
  });
}
