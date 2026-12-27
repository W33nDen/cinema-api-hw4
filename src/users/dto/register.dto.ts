import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
export class RegisterDto {
  @ApiProperty() @IsEmail() email!: string;
  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(8) password!: string;
  // Accepted for compatibility but deliberately ignored; registrations are always user role.
  @ApiPropertyOptional({
    type: String,
    description: 'Ignored; new accounts always receive the user role.',
  })
  @IsOptional()
  @IsString()
  role?: string;
}
