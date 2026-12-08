'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/figma/ui/dialog';
import { Button } from '@/components/figma/ui/button';
import { Input } from '@/components/figma/ui/input';
import { Label } from '@/components/figma/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/figma/ui/select';
import { Combobox } from '@/components/ui/combobox';
import { Switch } from '@/components/figma/ui/switch';
import { lt } from '@/lib/i18n/client';


interface FormData {
  name: string;
  identificationNumber: string;
  birthOrIncorporationDate: string;
  entityTypeUuid: string;
  sex: string;
  pensionScheme: string;
  countryUuid: string;
  addressLine1: string;
  addressLine2: string;
  zipCode: string;
  iban: string;
  swift: string;
  director: string;
  directorId: string;
  email: string;
  phone: string;
  orisId: string;
  defaultCostFcUuid: string;
  isActive: boolean;
  isEmploye: boolean;
  wasEmploye: boolean;
  insider: boolean;
  insiderUuid: string;
  insiderName: string;
}

interface FormErrors {
  [key: string]: string;
}

interface EntityType {
  entityTypeUuid: string;
  entityType: string;
  isNaturalPerson?: boolean;
  isIdExempt?: boolean;
}

interface Country {
  countryUuid: string;
  country: string;
}

interface CounteragentFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: any) => Promise<void>;
  editData?: any;
  entityTypes: EntityType[];
  countries: Country[];
  insiders: Array<{ counteragentUuid: string; label: string }>;
}

export function CounteragentFormDialog({
  isOpen,
  onClose,
  onSave,
  editData,
  entityTypes,
  countries,
  insiders
}: CounteragentFormDialogProps) {
  const [formData, setFormData] = useState<FormData>({
    name: '',
    identificationNumber: '',
    birthOrIncorporationDate: '',
    entityTypeUuid: '',
    sex: '',
    pensionScheme: '',
    countryUuid: '',
    addressLine1: '',
    addressLine2: '',
    zipCode: '',
    iban: '',
    swift: '',
    director: '',
    directorId: '',
    email: '',
    phone: '',
    orisId: '',
    defaultCostFcUuid: '',
    isActive: true,
    isEmploye: false,
    wasEmploye: false,
    insider: false,
    insiderUuid: '',
    insiderName: '',
  });

  const [formErrors, setFormErrors] = useState<FormErrors>({});
  // Default Cost Code options: cost codes (is_income = false) without child codes.
  const [costCodes, setCostCodes] = useState<Array<{ uuid: string; code: string; name: string }>>([]);
  useEffect(() => {
    if (!isOpen || costCodes.length > 0) return;
    let cancelled = false;
    fetch('/api/financial-codes?isIncome=false&leafOnly=true')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) setCostCodes(Array.isArray(data) ? data.filter((c: any) => c.uuid) : []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOpen, costCodes.length]);
  const [loading, setLoading] = useState(false);

  const getErrorMessage = (error: unknown): string => {
    if (error instanceof Error && error.message.trim()) {
      return error.message;
    }
    return 'Failed to save. Please try again.';
  };

  // Load edit data
  useEffect(() => {
    if (editData && isOpen) {
      const formatDateForInput = (dateStr: string | null) => {
        if (!dateStr) return '';
        try {
          const date = new Date(dateStr);
          if (isNaN(date.getTime())) return '';
          const d = String(date.getDate()).padStart(2, '0');
          const m = String(date.getMonth() + 1).padStart(2, '0');
          return `${d}.${m}.${date.getFullYear()}`;
        } catch {
          return '';
        }
      };

      setFormData({
        name: editData.name || '',
        identificationNumber: editData.identificationNumber || '',
        birthOrIncorporationDate: formatDateForInput(editData.birthOrIncorporationDate),
        entityTypeUuid: editData.entityTypeUuid || '',
        sex: editData.sex || '',
        pensionScheme: editData.pensionScheme === true ? 'true' : editData.pensionScheme === false ? 'false' : '',
        countryUuid: editData.countryUuid || '',
        addressLine1: editData.addressLine1 || '',
        addressLine2: editData.addressLine2 || '',
        zipCode: editData.zipCode || '',
        iban: editData.iban || '',
        swift: editData.swift || '',
        director: editData.director || '',
        directorId: editData.directorId || '',
        email: editData.email || '',
        phone: editData.phone || '',
        orisId: editData.orisId || '',
        defaultCostFcUuid: editData.defaultCostFcUuid || '',
        isActive: editData.isActive ?? true,
        isEmploye: editData.isEmploye ?? false,
        wasEmploye: editData.wasEmploye ?? false,
        insider: editData.insider ?? false,
        insiderUuid: editData.insiderUuid || '',
        insiderName:
          editData.insiderName ||
          insiders.find((i) => i.counteragentUuid === (editData.insiderUuid || ''))?.label ||
          '',
      });
    } else if (!editData && isOpen) {
      // Reset for add
      setFormData({
        name: '',
        identificationNumber: '',
        birthOrIncorporationDate: '',
        entityTypeUuid: '',
        sex: '',
        pensionScheme: '',
        countryUuid: '',
        addressLine1: '',
        addressLine2: '',
        zipCode: '',
        iban: '',
        swift: '',
        director: '',
        directorId: '',
        email: '',
        phone: '',
        orisId: '',
        defaultCostFcUuid: '',
        isActive: true,
        isEmploye: false,
        wasEmploye: false,
        insider: false,
        insiderUuid: '',
        insiderName: '',
      });
    }
    setFormErrors({});
  }, [editData, insiders, isOpen]);

  useEffect(() => {
    if (!formData.insider && (formData.insiderUuid || formData.insiderName)) {
      setFormData(prev => ({
        ...prev,
        insiderUuid: '',
        insiderName: '',
      }));
    }
  }, [formData.insider, formData.insiderName, formData.insiderUuid]);

  const selectedEntityType = entityTypes.find(et => et.entityTypeUuid === formData.entityTypeUuid);
  const isNaturalPerson = !!selectedEntityType?.isNaturalPerson;
  const isIdExempt = !!selectedEntityType?.isIdExempt;

  useEffect(() => {
    if (!isNaturalPerson && (formData.sex || formData.pensionScheme)) {
      setFormData(prev => ({
        ...prev,
        sex: '',
        pensionScheme: '',
      }));
    }
  }, [isNaturalPerson, formData.sex, formData.pensionScheme]);

  const validateForm = () => {
    const errors: FormErrors = {};

    // 1. Name - always mandatory
    if (!formData.name.trim()) {
      errors.name = 'Name is required';
    }

    // 2. Entity Type - always mandatory
    if (!formData.entityTypeUuid) {
      errors.entityTypeUuid = 'Entity Type is required';
    }

    // 3. ID - required unless entity type is exempt
    if (!isIdExempt && !formData.identificationNumber?.trim()) {
      errors.identificationNumber = 'ID Number is required';
    }

    // 4. Sex and Pension Scheme - mandatory for natural persons
    if (isNaturalPerson) {
      if (!formData.sex) {
        errors.sex = 'Sex is required for natural persons';
      }
      if (!formData.pensionScheme) {
        errors.pensionScheme = 'Pension Scheme is required for natural persons';
      }
    }

    // 5. Country - always mandatory
    if (!formData.countryUuid) {
      errors.countryUuid = 'Country is required';
    }

    // 6. Email validation (optional but if provided should be valid)
    if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      errors.email = 'Invalid email format';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    if (!validateForm()) return;

    setLoading(true);
    try {
      const payload = {
        name: formData.name,
        identification_number: formData.identificationNumber || null,
        birth_or_incorporation_date: (() => { if (!formData.birthOrIncorporationDate) return null; const bm = formData.birthOrIncorporationDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return bm ? `${bm[3]}-${bm[2]}-${bm[1]}` : formData.birthOrIncorporationDate; })(),
        sex: isNaturalPerson ? (formData.sex || null) : null,
        pension_scheme: isNaturalPerson
          ? (formData.pensionScheme === 'true' ? true : formData.pensionScheme === 'false' ? false : null)
          : null,
        address_line_1: formData.addressLine1 || null,
        address_line_2: formData.addressLine2 || null,
        zip_code: formData.zipCode || null,
        iban: formData.iban || null,
        swift: formData.swift || null,
        director: formData.director || null,
        director_id: formData.directorId || null,
        email: formData.email || null,
        phone: formData.phone || null,
        oris_id: formData.orisId || null,
        default_cost_fc_uuid: formData.defaultCostFcUuid || null,
        country_uuid: formData.countryUuid || null,
        entity_type_uuid: formData.entityTypeUuid || null,
        is_active: formData.isActive,
        is_emploee: formData.isEmploye,
        was_emploee: formData.wasEmploye,
        insider: formData.insider,
        insider_uuid: formData.insider ? (formData.insiderUuid || null) : null,
        insider_name: formData.insider ? (formData.insiderName.trim() || null) : null,
      };

      await onSave(payload);
      onClose();
    } catch (error) {
      console.error('Form submission error:', error);
      alert(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const updateField = (field: keyof FormData, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (formErrors[field]) {
      setFormErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editData ? lt('Edit Counteragent') : lt('Add New Counteragent')}</DialogTitle>
          <DialogDescription>
            {editData ? lt('Update counteragent information') : lt('Fill in the details to create a new counteragent')}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-4">
          {/* Name - Always Required */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="name" className="text-right">{lt('Name *')}</Label>
            <div className="col-span-3">
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => updateField('name', e.target.value)}
                className={formErrors.name ? 'border-red-500' : ''}
              />
              {formErrors.name && <p className="text-xs text-red-500 mt-1">{formErrors.name}</p>}
            </div>
          </div>

          {/* Entity Type - Always Required */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="entityType" className="text-right">{lt('Entity Type *')}</Label>
            <div className="col-span-3">
              <Combobox
                options={entityTypes.map(et => ({ value: et.entityTypeUuid, label: et.entityType, keywords: et.entityType }))}
                value={formData.entityTypeUuid}
                onValueChange={(value) => updateField('entityTypeUuid', value)}
                placeholder={lt('Select entity type')}
                searchPlaceholder={lt('Search entity types...')}
                emptyText={lt('No entity type found.')}
                triggerClassName={formErrors.entityTypeUuid ? 'border-red-500' : ''}
              />
              {formErrors.entityTypeUuid && <p className="text-xs text-red-500 mt-1">{formErrors.entityTypeUuid}</p>}
            </div>
          </div>

          {/* Identification Number */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="idNumber" className="text-right">{lt('ID Number')}</Label>
            <div className="col-span-3">
              <Input
                id="idNumber"
                value={formData.identificationNumber}
                onChange={(e) => updateField('identificationNumber', e.target.value)}
                className={formErrors.identificationNumber ? 'border-red-500' : ''}
              />
              {formErrors.identificationNumber && <p className="text-xs text-red-500 mt-1">{formErrors.identificationNumber}</p>}
            </div>
          </div>

          {/* Birth/Incorporation Date */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="birthDate" className="text-right">{lt('Birth/Inc Date')}</Label>
            <div className="col-span-3">
              <div className="flex gap-2">
                <Input
                  id="birthDate"
                  type="text"
                  value={formData.birthOrIncorporationDate}
                  onChange={(e) => {
                    let v = e.target.value.replace(/[^\d.]/g, '');
                    if (v.length === 2 && !v.includes('.')) v += '.';
                    else if (v.length === 5 && v.split('.').length === 2) v += '.';
                    if (v.length <= 10) updateField('birthOrIncorporationDate', v);
                  }}
                  placeholder="dd.mm.yyyy"
                  maxLength={10}
                  className="flex-1"
                />
                <input
                  type="date"
                  onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); updateField('birthOrIncorporationDate', `${d}.${m}.${y}`); } }}
                  className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                  title={lt('Pick date from calendar')}
                />
              </div>
            </div>
          </div>

          {/* Sex - Required for Natural Persons */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="sex" className="text-right">
              {lt('Sex')}{' '}{isNaturalPerson ? '*' : ''}
            </Label>
            <div className="col-span-3">
              <Select 
                value={formData.sex} 
                onValueChange={(value) => updateField('sex', value)}
                disabled={!isNaturalPerson}
              >
                <SelectTrigger className={formErrors.sex ? 'border-red-500' : ''}>
                  <SelectValue placeholder={lt('Select sex')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Male">{lt('Male')}</SelectItem>
                  <SelectItem value="Female">{lt('Female')}</SelectItem>
                </SelectContent>
              </Select>
              {formErrors.sex && <p className="text-xs text-red-500 mt-1">{formErrors.sex}</p>}
            </div>
          </div>

          {/* Pension Scheme - Required for Employees */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="pension" className="text-right">
              {lt('Pension Scheme')}{' '}{isNaturalPerson ? '*' : ''}
            </Label>
            <div className="col-span-3">
              <Select 
                value={formData.pensionScheme} 
                onValueChange={(value) => updateField('pensionScheme', value)}
                disabled={!isNaturalPerson}
              >
                <SelectTrigger className={formErrors.pensionScheme ? 'border-red-500' : ''}>
                  <SelectValue placeholder={lt('Select pension scheme')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">{lt('Yes')}</SelectItem>
                  <SelectItem value="false">{lt('No')}</SelectItem>
                </SelectContent>
              </Select>
              {formErrors.pensionScheme && <p className="text-xs text-red-500 mt-1">{formErrors.pensionScheme}</p>}
            </div>
          </div>

          {/* Country - Always Required */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="country" className="text-right">{lt('Country *')}</Label>
            <div className="col-span-3">
              <Combobox
                options={countries.map(c => ({ value: c.countryUuid, label: c.country, keywords: c.country }))}
                value={formData.countryUuid}
                onValueChange={(value) => updateField('countryUuid', value)}
                placeholder={lt('Select country')}
                searchPlaceholder={lt('Search countries...')}
                emptyText={lt('No country found.')}
                triggerClassName={formErrors.countryUuid ? 'border-red-500' : ''}
              />
              {formErrors.countryUuid && <p className="text-xs text-red-500 mt-1">{formErrors.countryUuid}</p>}
            </div>
          </div>

          {/* Address Line 1 */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="addr1" className="text-right">{lt('Address Line 1')}</Label>
            <div className="col-span-3">
              <Input
                id="addr1"
                value={formData.addressLine1}
                onChange={(e) => updateField('addressLine1', e.target.value)}
              />
            </div>
          </div>

          {/* Address Line 2 */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="addr2" className="text-right">{lt('Address Line 2')}</Label>
            <div className="col-span-3">
              <Input
                id="addr2"
                value={formData.addressLine2}
                onChange={(e) => updateField('addressLine2', e.target.value)}
              />
            </div>
          </div>

          {/* Zip Code */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="zip" className="text-right">{lt('Zip Code')}</Label>
            <div className="col-span-3">
              <Input
                id="zip"
                value={formData.zipCode}
                onChange={(e) => updateField('zipCode', e.target.value)}
              />
            </div>
          </div>

          {/* IBAN */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="iban" className="text-right">IBAN</Label>
            <div className="col-span-3">
              <Input
                id="iban"
                value={formData.iban}
                onChange={(e) => updateField('iban', e.target.value)}
              />
            </div>
          </div>

          {/* SWIFT */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="swift" className="text-right">SWIFT</Label>
            <div className="col-span-3">
              <Input
                id="swift"
                value={formData.swift}
                onChange={(e) => updateField('swift', e.target.value)}
              />
            </div>
          </div>

          {/* Director */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="director" className="text-right">{lt('Director')}</Label>
            <div className="col-span-3">
              <Input
                id="director"
                value={formData.director}
                onChange={(e) => updateField('director', e.target.value)}
              />
            </div>
          </div>

          {/* Director ID */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="directorId" className="text-right">{lt('Director ID')}</Label>
            <div className="col-span-3">
              <Input
                id="directorId"
                value={formData.directorId}
                onChange={(e) => updateField('directorId', e.target.value)}
              />
            </div>
          </div>

          {/* Email */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="email" className="text-right">{lt('Email')}</Label>
            <div className="col-span-3">
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => updateField('email', e.target.value)}
                className={formErrors.email ? 'border-red-500' : ''}
              />
              {formErrors.email && <p className="text-xs text-red-500 mt-1">{formErrors.email}</p>}
            </div>
          </div>

          {/* Phone */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="phone" className="text-right">{lt('Phone')}</Label>
            <div className="col-span-3">
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => updateField('phone', e.target.value)}
              />
            </div>
          </div>

          {/* ORIS ID */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="oris" className="text-right">ORIS ID</Label>
            <div className="col-span-3">
              <Input
                id="oris"
                value={formData.orisId}
                onChange={(e) => updateField('orisId', e.target.value)}
              />
            </div>
          </div>

          {/* Default Cost Code: incoming waybills from this counteragent get it as their financial code */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="default-cost-fc" className="text-right">{lt('Default Cost Code')}</Label>
            <div className="col-span-3">
              <Combobox
                options={[
                  { value: '', label: '— None —', keywords: 'none' },
                  ...costCodes.map((c) => ({ value: c.uuid, label: `${c.code} ${c.name}`, keywords: `${c.code} ${c.name}` })),
                ]}
                value={formData.defaultCostFcUuid}
                onValueChange={(value) => updateField('defaultCostFcUuid', value)}
                placeholder={lt('Select cost code')}
              />
            </div>
          </div>

          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="isActive" className="text-right">{lt('Status')}</Label>
            <div className="col-span-3">
              <div className="flex items-center space-x-2">
                <Switch
                  id="isActive"
                  checked={formData.isActive}
                  onCheckedChange={(checked) => updateField('isActive', checked)}
                />
                <span className="text-sm text-muted-foreground">
                  {formData.isActive ? lt('Active') : lt('Inactive')}
                </span>
              </div>
            </div>
          </div>

          {/* Is Employee */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="isEmploye" className="text-right">{lt('Is Employee')}</Label>
            <div className="col-span-3">
              <div className="flex items-center space-x-2">
                <Switch
                  id="isEmploye"
                  checked={formData.isEmploye}
                  onCheckedChange={(checked) => updateField('isEmploye', checked)}
                />
                <span className="text-sm text-muted-foreground">
                  {formData.isEmploye ? lt('Yes') : lt('No')}
                </span>
              </div>
            </div>
          </div>

          {/* Was Employee */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="wasEmploye" className="text-right">{lt('Was Employee')}</Label>
            <div className="col-span-3">
              <div className="flex items-center space-x-2">
                <Switch
                  id="wasEmploye"
                  checked={formData.wasEmploye}
                  onCheckedChange={(checked) => updateField('wasEmploye', checked)}
                />
                <span className="text-sm text-muted-foreground">
                  {formData.wasEmploye ? lt('Yes') : lt('No')}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="insider" className="text-right">{lt('Insider')}</Label>
            <div className="col-span-3">
              <div className="flex items-center space-x-2">
                <Switch
                  id="insider"
                  checked={formData.insider}
                  onCheckedChange={(checked) => updateField('insider', checked)}
                />
                <span className="text-sm text-muted-foreground">
                  {formData.insider ? lt('Yes') : lt('No')}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="insiderName" className="text-right">{lt('Insider Name')}</Label>
            <div className="col-span-3">
              <Input
                id="insiderName"
                value={formData.insiderName}
                onChange={(e) => updateField('insiderName', e.target.value)}
                placeholder={lt('Type insider name')}
                disabled={!formData.insider}
                className={formErrors.insiderName ? 'border-red-500' : ''}
              />
              {formErrors.insiderName && <p className="text-xs text-red-500 mt-1">{formErrors.insiderName}</p>}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {lt('Cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? lt('Saving...') : editData ? lt('Update') : lt('Create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
