import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiResponse,
} from '@nestjs/swagger';
import { parseUuidPipe } from '../common/pipes/parse-uuid.pipe';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateFilmDto } from './dto/create-film.dto';
import { UpdateFilmDto } from './dto/update-film.dto';
import { Film } from './entities/film.entity';
import { FilmsService } from './films.service';

@ApiTags('films')
@Controller('films')
export class FilmsController {
  constructor(private readonly filmsService: FilmsService) {}

  @Roles('admin')
  @ApiBearerAuth()
  @Post()
  @ApiOperation({ summary: 'Створити фільм' })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiForbiddenResponse({ description: 'Потрібна роль адміністратора' })
  @ApiCreatedResponse({ type: Film, description: 'Фільм створено' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'Поле відсутнє, має неправильний тип або зайве',
  })
  create(@Body() createFilmDto: CreateFilmDto): Promise<Film> {
    return this.filmsService.create(createFilmDto);
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'Список фільмів' })
  @ApiOkResponse({ type: [Film] })
  findAll(): Promise<Film[]> {
    return this.filmsService.findAll();
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Фільм за id' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: Film })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'id не є UUID',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'Фільм не знайдено',
  })
  findOne(@Param('id', parseUuidPipe) id: string): Promise<Film> {
    return this.filmsService.findOne(id);
  }

  @Roles('admin')
  @ApiBearerAuth()
  @Patch(':id')
  @ApiOperation({ summary: 'Оновити фільм (будь-яка підмножина полів)' })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiForbiddenResponse({ description: 'Потрібна роль адміністратора' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: Film, description: 'Оновлений фільм' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'id не є UUID або поле має неправильний тип',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'Фільм не знайдено',
  })
  update(
    @Param('id', parseUuidPipe) id: string,
    @Body() updateFilmDto: UpdateFilmDto,
  ): Promise<Film> {
    return this.filmsService.update(id, updateFilmDto);
  }

  @Roles('admin')
  @ApiBearerAuth()
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Видалити фільм' })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiForbiddenResponse({ description: 'Потрібна роль адміністратора' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Фільм видалено, тіло порожнє' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'id не є UUID',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'Фільм не знайдено',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'На фільм посилається хоча б один сеанс',
  })
  remove(@Param('id', parseUuidPipe) id: string): Promise<void> {
    return this.filmsService.remove(id);
  }
}
