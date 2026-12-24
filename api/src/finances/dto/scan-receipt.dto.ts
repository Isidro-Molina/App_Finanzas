import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ScanReceiptDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  hintText?: string;
}
