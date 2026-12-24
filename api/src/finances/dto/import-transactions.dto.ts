import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TransactionType } from '@prisma/client';
import { IsPositiveDecimal } from 'src/common/validators/is-positive-decimal.decorator';
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_RATE_TYPES,
} from 'src/users/user-preferences.constants';

export class ConfirmImportItemDto {
  @IsPositiveDecimal()
  @IsNotEmpty({ message: 'El monto es requerido' })
  amount: string;

  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES, { message: 'Moneda no soportada' })
  currency?: string;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsPositiveDecimal()
  originalAmount?: string | null;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsPositiveDecimal()
  exchangeRate?: string | null;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsIn(SUPPORTED_RATE_TYPES)
  rateType?: string | null;

  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type: TransactionType;

  @IsUUID()
  categoryId: string;

  @IsString()
  @IsNotEmpty({ message: 'La descripción es requerida' })
  @MaxLength(200)
  description: string;

  @IsDateString({}, { message: 'La fecha debe ser un string ISO 8601 válido' })
  date: string;
}

export class ConfirmImportDto {
  @IsArray()
  @ArrayMinSize(1, {
    message: 'Seleccioná al menos un movimiento para importar',
  })
  @ArrayMaxSize(500, {
    message: 'Podés importar hasta 500 movimientos por lote',
  })
  @ValidateNested({ each: true })
  @Type(() => ConfirmImportItemDto)
  items: ConfirmImportItemDto[];
}
