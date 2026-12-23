import { IsIn, IsOptional } from 'class-validator';

export class ToggleSplitPaidDto {
  @IsOptional()
  @IsIn(['ARS', 'USD', 'EUR', 'BRL'], {
    message: 'paidCurrency debe ser ARS, USD, EUR o BRL',
  })
  paidCurrency?: 'ARS' | 'USD' | 'EUR' | 'BRL';
}
