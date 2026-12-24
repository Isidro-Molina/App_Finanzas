import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateFeedbackDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'El mensaje de sugerencia es obligatorio' })
  @MinLength(3, { message: 'Contanos un poco más (mínimo 3 caracteres)' })
  @MaxLength(1000, {
    message: 'El mensaje no puede superar los 1000 caracteres',
  })
  message: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(30)
  platform?: string;
}
