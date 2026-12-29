import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ParseVoiceDto {
  @IsOptional()
  @IsString()
  @MaxLength(600)
  transcript?: string;
}
