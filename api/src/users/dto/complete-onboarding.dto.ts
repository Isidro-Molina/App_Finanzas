import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_REGIONS,
} from '../user-preferences.constants';
import type { CurrencyCode, RegionCode } from '../user-preferences.constants';

const normalizeOptionalString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class CompleteOnboardingDto {
  @IsIn(SUPPORTED_REGIONS, {
    message: 'regionCode debe ser AR, LATAM o GLOBAL',
  })
  regionCode: RegionCode;

  @IsOptional()
  @Transform(normalizeOptionalString)
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(60)
  paymentBank?: string | null;

  @IsOptional()
  @Transform(normalizeOptionalString)
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(80)
  paymentAlias?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Debés seleccionar al menos una moneda visible' })
  @ArrayUnique({ message: 'Las monedas visibles no pueden repetirse' })
  @IsIn(SUPPORTED_CURRENCIES, {
    each: true,
    message: 'Cada moneda debe ser ARS, USD, EUR o BRL',
  })
  visibleCurrencies?: CurrencyCode[];
}
