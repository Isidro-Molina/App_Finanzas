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
import { SplitItemDto } from './add-expense.dto';

export class UpdateExpenseDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  description?: string;

  @IsOptional()
  @IsPositiveDecimal()
  amount?: string;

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

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SplitItemDto)
  splits?: SplitItemDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100, {
    message: 'Un gasto grupal puede tener hasta 100 ítems desglosados',
  })
  @ValidateNested({ each: true })
  @Type(() => ExpenseItemDto)
  items?: ExpenseItemDto[];
}
