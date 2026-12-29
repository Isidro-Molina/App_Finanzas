import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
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
import { IsPositiveDecimal } from 'src/common/validators/is-positive-decimal.decorator';
import { ExpenseItemDto } from 'src/common/dto/expense-item.dto';
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_RATE_TYPES,
} from 'src/users/user-preferences.constants';

export class SplitItemDto {
  @IsUUID()
  userId: string;

  @IsPositiveDecimal()
  @IsNotEmpty()
  amount: string;
}

export class AddExpenseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  description: string;

  @IsPositiveDecimal()
  @IsNotEmpty()
  amount: string; // Monto total del gasto en ARS

  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES)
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

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  /**
   * splits: define cuánto le toca a cada miembro.
   * - Si se manda -> división personalizada.
   * - Si NO se manda -> el servicio divide en partes iguales entre todos los miembros.
   * La suma de splits debe ser igual al amount total (validado en el servicio).
   */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SplitItemDto)
  splits?: SplitItemDto[];

  /**
   * items: desglose opcional de elementos individuales que componen el gasto grupal.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100, {
    message: 'Un gasto grupal puede tener hasta 100 ítems desglosados',
  })
  @ValidateNested({ each: true })
  @Type(() => ExpenseItemDto)
  items?: ExpenseItemDto[];
}
