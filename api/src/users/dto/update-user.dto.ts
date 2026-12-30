import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { PaymentMethodDto } from './payment-method.dto';
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_REGIONS,
} from '../user-preferences.constants';
import type { CurrencyCode, RegionCode } from '../user-preferences.constants';

const normalizeOptionalNullableString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * DTO para actualizar el perfil del usuario autenticado.
 * Todos los campos son opcionales (partial update).
 *
 * La creación de usuario (con password) vive en AuthModule/dto/register.dto.ts
 */
export class UpdateUserDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  email?: string;

  @IsOptional()
  @Transform(normalizeOptionalNullableString)
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(500000, {
    message: 'La imagen es demasiado grande (máximo ~350KB)',
  })
  @Matches(
    /^(data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s]+)$/,
    {
      message:
        'La foto de perfil debe ser una imagen válida (JPEG, PNG o WebP)',
    },
  )
  avatarUrl?: string | null;

  @IsOptional()
  @IsIn(SUPPORTED_REGIONS, {
    message: 'regionCode debe ser AR, LATAM o GLOBAL',
  })
  regionCode?: RegionCode;

  @IsOptional()
  @Transform(normalizeOptionalNullableString)
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(80)
  paymentAlias?: string | null;

  @IsOptional()
  @Transform(normalizeOptionalNullableString)
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(60)
  paymentBank?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5, {
    message: 'Podés guardar hasta 5 cuentas de cobro',
  })
  @ValidateNested({ each: true })
  @Type(() => PaymentMethodDto)
  paymentMethods?: PaymentMethodDto[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Debés seleccionar al menos una moneda visible' })
  @ArrayUnique({ message: 'Las monedas visibles no pueden repetirse' })
  @IsIn(SUPPORTED_CURRENCIES, {
    each: true,
    message: 'Una o más monedas seleccionadas no están soportadas',
  })
  visibleCurrencies?: CurrencyCode[];

  @IsOptional()
  @IsBoolean()
  notificationsEnabled?: boolean;
}
