import { matchBrand, toJobDraft, type ParsedJob } from './job-draft';

const brands = [
  { uuid: 'b-smec', name: 'SMEC' },
  { uuid: 'b-mhi', name: 'Mitsubishi Heavy Industries (MHI)' },
  { uuid: 'b-na', name: 'N/A' },
];

describe('matchBrand', () => {
  it('matches a brand name ignoring case and spaces', () => {
    expect(matchBrand(' smec ', brands)).toBe('b-smec');
    expect(matchBrand('Mitsubishi  Heavy Industries (MHI)', brands)).toBe('b-mhi');
  });

  it('gives no brand for an empty, unknown or N/A name', () => {
    expect(matchBrand('', brands)).toBeNull();
    expect(matchBrand('Schindler', brands)).toBeNull();
    expect(matchBrand('N/A', brands)).toBeNull();
  });
});

describe('toJobDraft', () => {
  it('turns the model brand name into the brand UUID', () => {
    const parsed = {
      job_name: 'L1', factory_no: '', model: 'LEHY-M-II', floors: 0, stops: 20, doors: 20, speed_ms: 4, travel_mm: 0,
      shaft_width_mm: 0, shaft_depth_mm: 0, car_width_mm: 0, car_depth_mm: 0, car_height_mm: 0, door_width_mm: 0,
      door_height_mm: 0, door_type: '', manufacturing_standard: '', selling_price: 0, factory_cost: 96500, brand: 'SMEC',
    } satisfies ParsedJob;
    const draft = toJobDraft(parsed, brands);
    expect(draft.brand_uuid).toBe('b-smec');
    expect(draft.factory_cost).toBe(96500);
    expect(draft.selling_price).toBeNull();
  });
});
