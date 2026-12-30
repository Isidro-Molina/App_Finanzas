import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class AppleFullNameDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  givenName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  familyName?: string | null;
}

export class AppleAuthDto {
  @IsString()
  @IsNotEmpty({ message: 'El identityToken de Apple es obligatorio' })
  identityToken: string;

  @IsOptional()
  @IsString()
  authorizationCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  email?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => AppleFullNameDto)
  fullName?: AppleFullNameDto | null;
}
