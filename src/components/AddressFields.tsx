import React, { useId } from 'react';
import FieldFeedbackFrame from './ui/FieldFeedback';

import { COUNTRY_OPTIONS, countryCodeForName, countryNameForCode } from '../config/countryOptions';
import { INDIA_SUBDIVISION_NAMES } from '../config/indiaSubdivisions';
import Select from './ui/Select';

export interface StoredAddress {
  addressLine1: string;
  addressLine2: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  countryCode: string;
  fullAddress: string;
}

export interface AddressDraft {
  addressLine1: string;
  addressLine2: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  countryCode: string;
}

const ADDRESS_COUNTRY = 'India';
const ADDRESS_COUNTRY_CODE = 'IN';
const INDIA_PIN_RE = /^[1-9][0-9]{5}$/;

export const EMPTY_ADDRESS_DRAFT: AddressDraft = {
  addressLine1: '',
  addressLine2: '',
  locality: '',
  city: '',
  state: '',
  postalCode: '',
  country: ADDRESS_COUNTRY,
  countryCode: ADDRESS_COUNTRY_CODE,
};

export function draftFromStored ( address: StoredAddress | null | undefined ): AddressDraft {
  if ( !address ) return { ...EMPTY_ADDRESS_DRAFT };
  const rawCode = String( address.countryCode || '' ).trim().toUpperCase();
  const rawCountry = String( address.country || '' ).trim();
  const country = countryNameForCode( rawCode ) || rawCountry || ADDRESS_COUNTRY;
  const countryCode = countryCodeForName( country ) || rawCode || ADDRESS_COUNTRY_CODE;
  return {
    addressLine1: String( address.addressLine1 || '' ),
    addressLine2: String( address.addressLine2 || '' ),
    locality: String( address.locality || '' ),
    city: String( address.city || '' ),
    state: String( address.state || '' ),
    postalCode: String( address.postalCode || '' ),
    country,
    countryCode,
  };
}

export function addressDraftValid ( draft: AddressDraft, requireEveryField = false ): boolean {
  const country = draft.country.trim();
  const countryCode = countryCodeForName( country ) || draft.countryCode.trim().toUpperCase();
  if ( !draft.addressLine1.trim() || !draft.city.trim() || !draft.state.trim()
      || !draft.postalCode.trim() || !country || !countryCode ) return false;
  if ( requireEveryField && ( !draft.addressLine2.trim() || !draft.locality.trim() ) ) return false;
  if ( countryCode === ADDRESS_COUNTRY_CODE ) {
    return INDIA_PIN_RE.test( draft.postalCode.trim() );
  }
  return true;
}

export function addressPayload ( draft: AddressDraft ): Record<string, string> {
  const country = draft.country.trim();
  const countryCode = countryCodeForName( country ) || draft.countryCode.trim().toUpperCase();
  return {
    addressLine1: draft.addressLine1.trim(),
    addressLine2: draft.addressLine2.trim(),
    locality: draft.locality.trim(),
    city: draft.city.trim(),
    state: draft.state.trim(),
    postalCode: draft.postalCode.trim(),
    country,
    countryCode,
  };
}

interface Props {
  required?: boolean;
  requireEveryField?: boolean;
  value: AddressDraft;
  onChange: ( next: AddressDraft ) => void;
  disabled?: boolean;
  invalidField?: string;
  errorDescriptionId?: string;
  fieldErrorMessage?: string;
}

const AddressFields: React.FC<Props> = ( { value, onChange, disabled, invalidField, errorDescriptionId, fieldErrorMessage, required = true, requireEveryField = false } ) => {
  const postalHelpId = useId();
  const patch = ( field: keyof AddressDraft, next: string ) =>
    onChange( { ...value, [ field ]: next } );

  const countryCode = countryCodeForName( value.country ) || value.countryCode || ADDRESS_COUNTRY_CODE;
  const india = countryCode === ADDRESS_COUNTRY_CODE;
  const pinEntered = value.postalCode.trim().length > 0;
  const pinBad = india && pinEntered && !INDIA_PIN_RE.test( value.postalCode.trim() );

  const chooseCountry = ( country: string ): void => {
    const nextCode = countryCodeForName( country );
    onChange( {
      ...value,
      country,
      countryCode: nextCode,
      postalCode: value.postalCode,
    } );
  };

  return (
    <fieldset className="address-fields" disabled={ disabled }>
      <legend className="sr-only">{ required ? 'Address details' : 'Address (optional)' }</legend>

      <div className="address-grid">
        <FieldFeedbackFrame wide state={ invalidField === 'addressLine1' ? 'invalid' : undefined } message={ invalidField === 'addressLine1' ? fieldErrorMessage : undefined } id={ invalidField === 'addressLine1' && fieldErrorMessage ? errorDescriptionId : undefined }>
<label className="span-2" data-public-integrated-field="">
          <span>Street address</span>
          <input
            placeholder="Street address" data-public-neutral-placeholder=""
            value={ value.addressLine1 }
            onChange={ event => patch( 'addressLine1', event.target.value ) }
            autoComplete="address-line1"
            maxLength={ 200 }
            required={ required }
            aria-required={ required || undefined }
            aria-invalid={ invalidField === 'addressLine1' ? 'true' : undefined }
            aria-describedby={ invalidField === 'addressLine1' ? errorDescriptionId : undefined }
          />
        </label>
</FieldFeedbackFrame>

        <FieldFeedbackFrame wide state={ invalidField === 'addressLine2' ? 'invalid' : undefined } message={ invalidField === 'addressLine2' ? fieldErrorMessage : undefined } id={ invalidField === 'addressLine2' && fieldErrorMessage ? errorDescriptionId : undefined }>
<label className="span-2" data-public-integrated-field="">
          <span>Apartment / suite / unit</span>
          <input
            placeholder="Apartment / suite / unit" data-public-neutral-placeholder=""
            value={ value.addressLine2 }
            onChange={ event => patch( 'addressLine2', event.target.value ) }
            autoComplete="address-line2"
            maxLength={ 200 }
            required={ requireEveryField }
            aria-required={ requireEveryField || undefined }
            aria-invalid={ invalidField === 'addressLine2' ? 'true' : undefined }
            aria-describedby={ invalidField === 'addressLine2' ? errorDescriptionId : undefined }
          />
        </label>
</FieldFeedbackFrame>

        <FieldFeedbackFrame wide state={ invalidField === 'locality' ? 'invalid' : undefined } message={ invalidField === 'locality' ? fieldErrorMessage : undefined } id={ invalidField === 'locality' && fieldErrorMessage ? errorDescriptionId : undefined }>
<label className="span-2" data-public-integrated-field="">
          <span>Landmark / neighborhood</span>
          <input
            placeholder="Landmark / neighborhood" data-public-neutral-placeholder=""
            value={ value.locality }
            onChange={ event => patch( 'locality', event.target.value ) }
            autoComplete="address-level3"
            maxLength={ 100 }
            required={ requireEveryField }
            aria-required={ requireEveryField || undefined }
            aria-invalid={ invalidField === 'locality' ? 'true' : undefined }
            aria-describedby={ invalidField === 'locality' ? errorDescriptionId : undefined }
          />
        </label>
</FieldFeedbackFrame>

        <FieldFeedbackFrame state={ invalidField === 'city' ? 'invalid' : undefined } message={ invalidField === 'city' ? fieldErrorMessage : undefined } id={ invalidField === 'city' && fieldErrorMessage ? errorDescriptionId : undefined }>
<label data-public-integrated-field="">
          <span>City</span>
          <input
            placeholder="City" data-public-neutral-placeholder=""
            value={ value.city }
            onChange={ event => patch( 'city', event.target.value ) }
            autoComplete="address-level2"
            maxLength={ 100 }
            required={ required }
            aria-required={ required || undefined }
            aria-invalid={ invalidField === 'city' ? 'true' : undefined }
            aria-describedby={ invalidField === 'city' ? errorDescriptionId : undefined }
          />
        </label>
</FieldFeedbackFrame>

        { india ? (
          <FieldFeedbackFrame state={ invalidField === 'state' ? 'invalid' : undefined } message={ invalidField === 'state' ? fieldErrorMessage : undefined } id={ invalidField === 'state' && fieldErrorMessage ? errorDescriptionId : undefined }>
          <Select
            className="address-state"
            menuClassName="public-checkout-select"
            label="State / region"
            disabled={ disabled }
            value={ value.state }
            onChange={ next => patch( 'state', next ) }
            invalid={ invalidField === 'state' }
            describedBy={ invalidField === 'state' ? errorDescriptionId : undefined }
            required={ required }
            options={ [
              { value: '', label: 'Select a state' },
              ...INDIA_SUBDIVISION_NAMES.map( name => ( { value: name, label: name } ) ),
            ] }
          />
          </FieldFeedbackFrame>
        ) : (
          <FieldFeedbackFrame state={ invalidField === 'state' ? 'invalid' : undefined } message={ invalidField === 'state' ? fieldErrorMessage : undefined } id={ invalidField === 'state' && fieldErrorMessage ? errorDescriptionId : undefined }>
<label data-public-integrated-field="">
            <span>State / region</span>
            <input
              placeholder="State / region" data-public-neutral-placeholder=""
              value={ value.state }
              onChange={ event => patch( 'state', event.target.value ) }
              autoComplete="address-level1"
              maxLength={ 100 }
              required={ required }
            aria-required={ required || undefined }
              aria-invalid={ invalidField === 'state' ? 'true' : undefined }
            aria-describedby={ invalidField === 'state' ? errorDescriptionId : undefined }
            />
          </label>
</FieldFeedbackFrame>
        ) }

        <FieldFeedbackFrame state={ pinBad || invalidField === 'postalCode' ? 'invalid' : india && pinEntered ? 'valid' : undefined } label={ !pinBad && invalidField !== 'postalCode' ? 'PIN format valid' : undefined } message={ invalidField === 'postalCode' && fieldErrorMessage ? fieldErrorMessage : pinBad ? 'Enter a valid six-digit Indian PIN code.' : undefined } id={ invalidField === 'postalCode' && fieldErrorMessage ? errorDescriptionId : pinBad ? postalHelpId : undefined }>
<label data-public-integrated-field="">
          <span>Postal code</span>
          <input
            placeholder="Postal code" data-public-neutral-placeholder=""
            value={ value.postalCode }
            onChange={ event => patch(
              'postalCode',
              india
                ? event.target.value.replace( /\D/g, '' ).slice( 0, 6 )
                : event.target.value.slice( 0, 100 )
            ) }
            autoComplete="postal-code"
            inputMode={ india ? 'numeric' : 'text' }
            maxLength={ india ? 6 : 100 }
            required={ required }
            aria-required={ required || undefined }
            aria-invalid={ pinBad || invalidField === 'postalCode' ? 'true' : undefined }
            aria-describedby={ invalidField === 'postalCode' && fieldErrorMessage ? errorDescriptionId : pinBad ? postalHelpId : invalidField === 'postalCode' ? errorDescriptionId : undefined }
          />
        </label>
</FieldFeedbackFrame>

        <FieldFeedbackFrame state={ invalidField === 'country' || invalidField === 'countryCode' ? 'invalid' : undefined } message={ invalidField === 'country' || invalidField === 'countryCode' ? fieldErrorMessage : undefined } id={ ( invalidField === 'country' || invalidField === 'countryCode' ) && fieldErrorMessage ? errorDescriptionId : undefined }>
        <Select
          className="address-country"
          menuClassName="public-checkout-select"
          label="Country"
          disabled={ disabled }
          value={ value.country }
          onChange={ chooseCountry }
          invalid={ invalidField === 'country' || invalidField === 'countryCode' }
          describedBy={ invalidField === 'country' || invalidField === 'countryCode' ? errorDescriptionId : undefined }
          required={ required }
          options={ COUNTRY_OPTIONS.map( item => ( { value: item.name, label: item.name } ) ) }
        />
        </FieldFeedbackFrame>
      </div>


      <style jsx>{`
        .address-fields{
          margin:24px 0 0;padding:0;border:0;min-inline-size:0;
        }
        .sr-only{
          position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;
          clip:rect(0,0,0,0);white-space:nowrap;border:0;
        }
        .address-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 24px;align-items:start}
        .span-2{grid-column:1/-1}
        label{
          display:flex;flex-direction:column;gap:7px;min-inline-size:0;
          color:var(--public-text);font-size:var(--public-supporting-size);font-weight:600;
        }
        label>span{min-inline-size:0;overflow-wrap:anywhere}
        input{
          min-inline-size:0;width:100%;min-height:54px;padding:0 2px;box-sizing:border-box;
          border:0;border-bottom:1px solid var(--public-hairline);border-radius:0;
          background:transparent;color:var(--public-text);
          font:var(--public-body-weight) var(--public-body-size)/1.2 var(--font-sans);
          box-shadow:none;outline:0;-webkit-appearance:none;appearance:none;
          transition:border-color .2s,box-shadow .2s;
        }
        input::placeholder{color:var(--public-muted)}
        input:focus{
          border-bottom-color:var(--public-brand-green);
          box-shadow:0 2px 0 0 var(--public-brand-green);
        }
        input:focus-visible{outline:var(--public-form-focus-width) solid var(--public-form-focus-color);outline-offset:var(--public-form-focus-offset)}
        input[aria-invalid='true']{
          border-bottom-color:var(--public-brand-green);
          box-shadow:0 2px 0 0 var(--public-brand-green);
        }

        .address-grid :global(.address-state),
        .address-grid :global(.address-country){
          min-inline-size:0;width:100%;
        }
        .address-grid :global(.address-state .ui-field-label),
        .address-grid :global(.address-country .ui-field-label){
          margin:0 0 7px;color:var(--public-text);font-size:var(--public-supporting-size);font-weight:600;line-height:1.4;
        }
        /* The shared public form theme owns the dropdown surface and focus. */
        @media(max-width:767px){
          .address-grid{grid-template-columns:1fr;gap:18px}
          .span-2{grid-column:auto}
          input{min-height:52px;font-size:16px}
        }
      `}</style>
    </fieldset>
  );
};

export default AddressFields;
