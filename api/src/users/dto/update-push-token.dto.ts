import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class UpdatePushTokenDto {
  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  @MaxLength(200)
  @Matches(/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/, {
    message: 'Token de notificaciones push inválido',
  })
  expoPushToken?: string | null;

  @IsOptional()
  @IsBoolean()
  notificationsEnabled?: boolean;
}
