import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_RELEASE_YEAR, MIN_RELEASE_YEAR } from './create-film.dto';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Any subset of the film fields; omitted fields remain unchanged, null is invalid. */
export class UpdateFilmDto {
  @ApiPropertyOptional({
    example: 'Тіні забутих предків',
    description: 'Назва фільму',
    maxLength: 200,
  })
  @Transform(trim)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: '$property має бути рядком' })
  @IsNotEmpty({ message: '$property не може бути порожнім' })
  @MaxLength(200, { message: '$property має бути не довшим за 200 символів' })
  title?: string;

  @ApiPropertyOptional({
    example: 97,
    description: 'Тривалість у хвилинах (ціле додатне число)',
    minimum: 1,
    maximum: 2_147_483_647,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt({ message: '$property має бути цілим числом' })
  @IsPositive({ message: '$property має бути додатним числом' })
  @Max(2_147_483_647, {
    message: '$property перевищує допустиме значення integer',
  })
  durationMinutes?: number;

  @ApiPropertyOptional({
    example: 1965,
    description: `Рік виходу (ціле число від ${MIN_RELEASE_YEAR} до поточного року + 10)`,
    minimum: MIN_RELEASE_YEAR,
    maximum: MAX_RELEASE_YEAR,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt({ message: '$property має бути цілим числом' })
  @Min(MIN_RELEASE_YEAR, {
    message: '$property має бути не меншим за $constraint1',
  })
  @Max(MAX_RELEASE_YEAR, {
    message: '$property має бути не більшим за $constraint1',
  })
  releaseYear?: number;
}
