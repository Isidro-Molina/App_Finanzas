import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsPositiveDecimal } from '../validators/is-positive-decimal.decorator';

export class ExpenseItemDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del ítem es requerido' })
  @MaxLength(120, {
    message: 'El nombre del ítem no puede superar los 120 caracteres',
  })
  name: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'La cantidad debe ser un número válido' },
  )
  @Min(0.01, { message: 'La cantidad debe ser mayor a cero' })
  @Max(10000, { message: 'La cantidad no puede superar 10.000' })
  quantity?: number;

  @IsPositiveDecimal()
  @IsNotEmpty({ message: 'El precio unitario es requerido' })
  unitPrice: string;
}

export interface NormalizedExpenseItem {
  name: string;
  quantity: string;
  unitPrice: string;
  total: string;
  position: number;
}

export function normalizeAndValidateExpenseItems(
  items: ExpenseItemDto[] | undefined,
  expectedTotal: number,
): NormalizedExpenseItem[] {
  if (!items || items.length === 0) return [];

  const normalized: NormalizedExpenseItem[] = items.map((item, idx) => {
    const cleanName = item.name.trim().slice(0, 120);
    if (!cleanName) {
      throw new BadRequestException(
        `El nombre del ítem #${idx + 1} no puede estar vacío`,
      );
    }
    const qty =
      item.quantity !== undefined && item.quantity !== null
        ? Number(item.quantity)
        : 1;
    const unit = parseFloat(item.unitPrice);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException(
        `Cantidad inválida en el ítem "${cleanName}"`,
      );
    }
    if (!Number.isFinite(unit) || unit <= 0) {
      throw new BadRequestException(
        `Precio unitario inválido en el ítem "${cleanName}"`,
      );
    }
    const total = +(qty * unit).toFixed(2);
    return {
      name: cleanName,
      quantity: qty.toFixed(2),
      unitPrice: unit.toFixed(2),
      total: total.toFixed(2),
      position: idx,
    };
  });

  const sum = normalized.reduce((acc, it) => acc + parseFloat(it.total), 0);
  if (Math.abs(sum - expectedTotal) > 0.05) {
    throw new BadRequestException(
      `La suma de los ítems (${sum.toFixed(2)}) debe coincidir con el monto total del gasto (${expectedTotal.toFixed(2)})`,
    );
  }

  return normalized;
}
