import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { parseUuidPipe } from '../common/pipes/parse-uuid.pipe';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { Booking, SeatStatus } from './entities/booking.entity';
@ApiTags('bookings')
@Controller()
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}
  @Get('bookings')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiOperation({ summary: 'Усі бронювання (адміністратор)' })
  @ApiOkResponse({ type: [Booking] })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiForbiddenResponse({ description: 'Потрібна роль адміністратора' })
  findAll(): Promise<Booking[]> {
    return this.bookingsService.findAll();
  }
  @Public()
  @Get('showings/:id/seats')
  @ApiTags('showings')
  @ApiOperation({ summary: 'Схема залу для сеансу' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: [SeatStatus] })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  getSeats(@Param('id', parseUuidPipe) id: string): Promise<SeatStatus[]> {
    return this.bookingsService.getSeatMap(id);
  }
  @Post('showings/:id/bookings')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Забронювати місця від імені поточного користувача',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiCreatedResponse({ type: Booking })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto })
  create(
    @Param('id', parseUuidPipe) id: string,
    @Body() dto: CreateBookingDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Booking> {
    return this.bookingsService.create(id, dto, user.id);
  }
  @Get('showings/:id/bookings')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiOperation({ summary: 'Бронювання сеансу (адміністратор)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: [Booking] })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiForbiddenResponse({ description: 'Потрібна роль адміністратора' })
  findByShowing(@Param('id', parseUuidPipe) id: string): Promise<Booking[]> {
    return this.bookingsService.findByShowing(id);
  }
  @Get('bookings/my')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Мої бронювання з деталями сеансів' })
  @ApiOkResponse({ type: [Booking] })
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  findMine(@CurrentUser() user: AuthUser): Promise<Booking[]> {
    return this.bookingsService.findMine(user.id);
  }
  @Delete('bookings/:id')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Скасувати власне бронювання (адміністратор може будь-яке)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, description: 'Потрібна автентифікація' })
  @ApiForbiddenResponse({
    description: 'Бронювання належить іншому користувачу',
  })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  remove(
    @Param('id', parseUuidPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.bookingsService.remove(id, user);
  }
}
