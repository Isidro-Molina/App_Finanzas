import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TransactionType } from '@prisma/client';
import { SUPPORTED_CURRENCIES } from 'src/users/user-preferences.constants';

const toTrimmedString = ({ value }: { value: unknown }) =>
  typeof value === 'number'
    ? String(value)
    : typeof value === 'string'
      ? value.trim()
      : value;

const toUpperTrimmedString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class ManualShortcutDto {
  @Transform(toTrimmedString)
  @IsString()
  @IsNotEmpty({ message: 'El monto es requerido' })
  @MaxLength(40)
  amount: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  categoryName?: string;

  @IsOptional()
  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type?: TransactionType;

  @IsOptional()
  @Transform(toUpperTrimmedString)
  @IsIn(SUPPORTED_CURRENCIES, { message: 'Moneda no soportada' })
  currency?: string;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha debe ser ISO 8601 válida' })
  date?: string;
}

export class ApplePayShortcutDto {
  @Transform(toTrimmedString)
  @IsString()
  @IsNotEmpty({ message: 'El monto es requerido' })
  @MaxLength(40)
  amount: string;

  @IsString()
  @IsNotEmpty({ message: 'El comercio es requerido' })
  @MaxLength(160)
  merchant: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  cardName?: string;

  @IsOptional()
  @Transform(toUpperTrimmedString)
  @IsIn(SUPPORTED_CURRENCIES, { message: 'Moneda no soportada' })
  currency?: string;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha debe ser ISO 8601 válida' })
  date?: string;
}

export class EmailShortcutDto {
  @IsString()
  @IsNotEmpty({ message: 'El asunto del correo es requerido' })
  @MaxLength(300)
  subject: string;

  @IsString()
  @IsNotEmpty({ message: 'El contenido del correo es requerido' })
  @MaxLength(15000)
  body: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  sender?: string;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha debe ser ISO 8601 válida' })
  date?: string;
}
