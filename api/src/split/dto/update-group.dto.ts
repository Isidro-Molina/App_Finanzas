import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class DefaultSplitParticipantDto {
  @IsUUID('4', { message: 'El identificador de miembro es inválido' })
  userId: string;

  @IsBoolean()
  included: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  percentage?: number;
}

export class DefaultSplitConfigDto {
  @IsIn(['EQUAL', 'PERCENTAGE'], {
    message: 'El modo de división por defecto debe ser EQUAL o PERCENTAGE',
  })
  mode: 'EQUAL' | 'PERCENTAGE';

  @IsArray()
  @ArrayMinSize(1, {
    message: 'Debés configurar al menos un participante en la división',
  })
  @ValidateNested({ each: true })
  @Type(() => DefaultSplitParticipantDto)
  participants: DefaultSplitParticipantDto[];
}

export class UpdateGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(60, { message: 'El nombre no puede superar los 60 caracteres' })
  name?: string;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(300, {
    message: 'La descripción no puede superar los 300 caracteres',
  })
  description?: string | null;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(500000, {
    message: 'La imagen es demasiado grande (máximo ~350KB)',
  })
  @Matches(/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/, {
    message:
      'El ícono debe ser una imagen válida en formato base64 (JPEG, PNG o WebP)',
  })
  icon?: string | null;

  @IsOptional()
  @IsBoolean()
  strictPayments?: boolean;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @ValidateNested()
  @Type(() => DefaultSplitConfigDto)
  defaultSplitConfig?: DefaultSplitConfigDto | null;
}
