import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, TextField } from '../../components/ui';
import { countInput, decimalNumber } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';
import {
  AMENITY_KEYS,
  CONDITION_LEVELS,
  DPE_GRADES,
  PROPERTY_TYPES,
  QUALITY_LEVELS,
  type Amenity,
  type AmenityKey,
  type Condition,
  type Dpe,
  type PropertyType,
  type Quality,
  type RealEstateDetails,
} from '../../lib/realEstate';

// Numeric fields are kept as strings while editing, parsed on save.
const DECIMAL_KEYS = [
  'purchasePrice',
  'agencyFees',
  'notaryFees',
  'worksFees',
  'furnishingFees',
  'gardenSqm',
  'balconySqm',
] as const;
const COUNT_KEYS = [
  'floor',
  'buildingFloors',
  'rooms',
  'bathrooms',
  'garages',
  'parkingSpots',
] as const;
const NUM_KEYS = [...DECIMAL_KEYS, ...COUNT_KEYS];
const isCount = (k: string) => (COUNT_KEYS as readonly string[]).includes(k);
const readNum = (k: string, typed: string) =>
  isCount(k) ? countInput(typed) : decimalNumber(typed, activeLocale());

/** The first figure of the sheet that cannot be read, so the form can name it. */
export function unreadableSheetField(sheet: PropertySheetState) {
  const key = NUM_KEYS.find((k) => Number.isNaN(readNum(k, sheet.nums[k] ?? '')));
  return key && { key, count: isCount(key) };
}

/** The extended sheet while it is being edited: every field a string or a flag,
 * because a form holds what was typed, not what will be stored. */
export interface PropertySheetState {
  description: string;
  propertyType: string;
  dpe: string;
  elevator: boolean;
  isNew: boolean;
  furnished: boolean;
  nums: Record<string, string>;
  amenities: Record<string, { quality: string; condition: string }>;
}

/** The stored details JSON, opened up for editing. */
export function readPropertySheet(details: RealEstateDetails | null): PropertySheetState {
  const d0 = details ?? {};
  const nums: Record<string, string> = {};
  for (const k of NUM_KEYS) {
    const v = (d0 as Record<string, unknown>)[k];
    nums[k] = typeof v === 'number' ? String(v) : '';
  }
  const amenities: Record<string, { quality: string; condition: string }> = {};
  for (const k of AMENITY_KEYS) {
    amenities[k] = {
      quality: d0.amenities?.[k]?.quality ?? '',
      condition: d0.amenities?.[k]?.condition ?? '',
    };
  }
  return {
    description: d0.description ?? '',
    propertyType: d0.propertyType ?? '',
    dpe: d0.dpe ?? '',
    elevator: !!d0.elevator,
    isNew: !!d0.isNew,
    furnished: !!d0.furnished,
    nums,
    amenities,
  };
}

/** The details payload to store, omitting empty or undefined fields. */
export function buildPropertyDetails(sheet: PropertySheetState): RealEstateDetails {
  const out: RealEstateDetails = {};
  if (sheet.description.trim()) out.description = sheet.description.trim();
  if (sheet.propertyType) out.propertyType = sheet.propertyType as PropertyType;
  if (sheet.dpe) out.dpe = sheet.dpe as Dpe;
  for (const k of NUM_KEYS) {
    const n = readNum(k, sheet.nums[k] ?? '');
    if (n !== undefined) (out as Record<string, unknown>)[k] = n;
  }
  if (sheet.elevator) out.elevator = true;
  if (sheet.isNew) out.isNew = true;
  if (sheet.furnished) out.furnished = true;
  const am: Partial<Record<AmenityKey, Amenity>> = {};
  for (const k of AMENITY_KEYS) {
    const a = sheet.amenities[k];
    const entry: Amenity = {};
    if (a?.quality) entry.quality = a.quality as Quality;
    if (a?.condition) entry.condition = a.condition as Condition;
    if (entry.quality || entry.condition) am[k] = entry;
  }
  if (Object.keys(am).length > 0) out.amenities = am;
  return out;
}

/**
 * The fields describing the property itself: what it is, what it cost, how big it
 * is, what it has. Most of them are stored in the details JSON; the surface, build
 * year and address are account columns, so they are passed in on their own.
 */
export function PropertySheet({
  sheet,
  onChange,
  address,
  onAddressChange,
  area,
  onAreaChange,
  builtYear,
  onBuiltYearChange,
}: {
  sheet: PropertySheetState;
  onChange: (patch: Partial<PropertySheetState>) => void;
  address: string;
  onAddressChange: (v: string) => void;
  area: string;
  onAreaChange: (v: string) => void;
  builtYear: string;
  onBuiltYearChange: (v: string) => void;
}) {
  const { t } = useTranslation('realEstate');
  const setNum = (k: string, v: string) => onChange({ nums: { ...sheet.nums, [k]: v } });
  const setAmenity = (k: string, field: 'quality' | 'condition', v: string) =>
    onChange({ amenities: { ...sheet.amenities, [k]: { ...sheet.amenities[k]!, [field]: v } } });

  return (
    <>
      {/* General */}
      <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('sheet.sections.general')}
        </p>
        <TextField
          id="pe-desc"
          label={t('sheet.description')}
          value={sheet.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField
            label={t('sheet.propertyType')}
            value={sheet.propertyType}
            onChange={(v) => onChange({ propertyType: v })}
            options={[
              { value: '', label: t('sheet.none') },
              ...PROPERTY_TYPES.map((v) => ({ value: v, label: t(`sheet.type.${v}`) })),
            ]}
          />
          <SelectField
            label={t('sheet.dpe')}
            value={sheet.dpe}
            onChange={(v) => onChange({ dpe: v })}
            options={[
              { value: '', label: t('sheet.none') },
              ...DPE_GRADES.map((v) => ({ value: v, label: v })),
            ]}
          />
        </div>
        <TextField
          id="pe-addr"
          label={t('form.address')}
          value={address}
          onChange={(e) => onAddressChange(e.target.value)}
        />
      </div>

      {/* Purchase & fees */}
      <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('sheet.sections.purchase')}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="pe-purchase"
            inputMode="decimal"
            label={t('sheet.purchasePrice')}
            value={sheet.nums.purchasePrice ?? ''}
            onChange={(e) => setNum('purchasePrice', e.target.value)}
          />
          <TextField
            id="pe-agency"
            inputMode="decimal"
            label={t('sheet.agencyFees')}
            value={sheet.nums.agencyFees ?? ''}
            onChange={(e) => setNum('agencyFees', e.target.value)}
          />
          <TextField
            id="pe-notary"
            inputMode="decimal"
            label={t('sheet.notaryFees')}
            value={sheet.nums.notaryFees ?? ''}
            onChange={(e) => setNum('notaryFees', e.target.value)}
          />
          <TextField
            id="pe-works"
            inputMode="decimal"
            label={t('sheet.worksFees')}
            value={sheet.nums.worksFees ?? ''}
            onChange={(e) => setNum('worksFees', e.target.value)}
          />
          <TextField
            id="pe-furnish"
            inputMode="decimal"
            label={t('sheet.furnishingFees')}
            value={sheet.nums.furnishingFees ?? ''}
            onChange={(e) => setNum('furnishingFees', e.target.value)}
          />
        </div>
      </div>

      {/* Surface & rooms */}
      <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('sheet.sections.surface')}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="pe-area"
            inputMode="numeric"
            label={t('form.area')}
            value={area}
            onChange={(e) => onAreaChange(e.target.value)}
          />
          <TextField
            id="pe-built"
            inputMode="numeric"
            label={t('form.builtYear')}
            value={builtYear}
            onChange={(e) => onBuiltYearChange(e.target.value)}
          />
          <TextField
            id="pe-floor"
            inputMode="numeric"
            label={t('sheet.floor')}
            value={sheet.nums.floor ?? ''}
            onChange={(e) => setNum('floor', e.target.value)}
          />
          <TextField
            id="pe-bfloors"
            inputMode="numeric"
            label={t('sheet.buildingFloors')}
            value={sheet.nums.buildingFloors ?? ''}
            onChange={(e) => setNum('buildingFloors', e.target.value)}
          />
          <TextField
            id="pe-rooms"
            inputMode="numeric"
            label={t('sheet.rooms')}
            value={sheet.nums.rooms ?? ''}
            onChange={(e) => setNum('rooms', e.target.value)}
          />
          <TextField
            id="pe-baths"
            inputMode="numeric"
            label={t('sheet.bathrooms')}
            value={sheet.nums.bathrooms ?? ''}
            onChange={(e) => setNum('bathrooms', e.target.value)}
          />
          <TextField
            id="pe-garages"
            inputMode="numeric"
            label={t('sheet.garages')}
            value={sheet.nums.garages ?? ''}
            onChange={(e) => setNum('garages', e.target.value)}
          />
          <TextField
            id="pe-parking"
            inputMode="numeric"
            label={t('sheet.parkingSpots')}
            value={sheet.nums.parkingSpots ?? ''}
            onChange={(e) => setNum('parkingSpots', e.target.value)}
          />
          <TextField
            id="pe-garden"
            inputMode="decimal"
            label={t('sheet.gardenSqm')}
            value={sheet.nums.gardenSqm ?? ''}
            onChange={(e) => setNum('gardenSqm', e.target.value)}
          />
          <TextField
            id="pe-balcony"
            inputMode="decimal"
            label={t('sheet.balconySqm')}
            value={sheet.nums.balconySqm ?? ''}
            onChange={(e) => setNum('balconySqm', e.target.value)}
          />
        </div>
      </div>

      {/* Options */}
      <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('sheet.sections.options')}
        </p>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={sheet.elevator}
              onChange={(e) => onChange({ elevator: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('sheet.elevator')}</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={sheet.isNew}
              onChange={(e) => onChange({ isNew: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('sheet.isNew')}</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={sheet.furnished}
              onChange={(e) => onChange({ furnished: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('sheet.furnished')}</span>
          </label>
        </div>
      </div>

      {/* Amenities matrix */}
      <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('sheet.sections.amenities')}
        </p>
        <div className="grid grid-cols-[1fr_1fr_1fr] items-center gap-x-2 gap-y-2">
          <span />
          <span className="text-[11px] max-md:text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('sheet.quality')}
          </span>
          <span className="text-[11px] max-md:text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('sheet.condition')}
          </span>
          {AMENITY_KEYS.map((k) => (
            <Fragment key={k}>
              <span className="text-sm text-ink-soft">{t(`sheet.amenity.${k}`)}</span>
              <Select
                fullWidth
                value={sheet.amenities[k]!.quality}
                ariaLabel={`${t(`sheet.amenity.${k}`)}, ${t('sheet.quality')}`}
                onChange={(v) => setAmenity(k, 'quality', v)}
                options={[
                  { value: '', label: t('sheet.none') },
                  ...QUALITY_LEVELS.map((v) => ({
                    value: v,
                    label: t(`sheet.qualityLevel.${v}`),
                  })),
                ]}
              />
              <Select
                fullWidth
                value={sheet.amenities[k]!.condition}
                ariaLabel={`${t(`sheet.amenity.${k}`)}, ${t('sheet.condition')}`}
                onChange={(v) => setAmenity(k, 'condition', v)}
                options={[
                  { value: '', label: t('sheet.none') },
                  ...CONDITION_LEVELS.map((v) => ({
                    value: v,
                    label: t(`sheet.conditionLevel.${v}`),
                  })),
                ]}
              />
            </Fragment>
          ))}
        </div>
      </div>
    </>
  );
}

// Themed dropdown wrapped in an uppercase field label, matching TextField.
function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <Select fullWidth value={value} onChange={onChange} options={options} ariaLabel={label} />
    </label>
  );
}
