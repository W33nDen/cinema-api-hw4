import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { AuthUser } from '../auth/types/auth-user';
import { HallsService } from '../halls/halls.service';
import { Seat } from '../halls/entities/seat.entity';
import { ShowingEntity } from '../showings/entities/showing-record.entity';
import { CreateBookingDto } from './dto/create-booking.dto';
import { Booking, SeatStatus } from './entities/booking.entity';
import { BookingEntity } from './entities/booking-record.entity';
import { BookingSeatEntity } from './entities/booking-seat.entity';
const seatKey = (s: Seat) => `${s.row}:${s.seat}`;
const seatLabel = (s: Seat) => `ряд ${s.row}, місце ${s.seat}`;
const MAX_INT = 2_147_483_647;
@Injectable()
export class BookingsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hallsService: HallsService,
    @InjectRepository(BookingEntity)
    private readonly bookings: Repository<BookingEntity>,
    @InjectRepository(BookingSeatEntity)
    private readonly bookingSeats: Repository<BookingSeatEntity>,
    @InjectRepository(ShowingEntity)
    private readonly showings: Repository<ShowingEntity>,
  ) {}
  async findAll(): Promise<Booking[]> {
    return (
      await this.bookings.find({
        relations: { seats: true, showing: { film: true, hall: true } },
        order: { createdAt: 'ASC', id: 'ASC' },
      })
    ).map((r) => this.toView(r));
  }
  async findMine(userId: string): Promise<Booking[]> {
    return (
      await this.bookings.find({
        where: { userId },
        relations: { seats: true, showing: { film: true, hall: true } },
        order: { createdAt: 'ASC', id: 'ASC' },
      })
    ).map((r) => this.toView(r));
  }
  async findByShowing(showingId: string): Promise<Booking[]> {
    await this.requireShowing(showingId);
    return (
      await this.bookings.find({
        where: { showingId },
        relations: { seats: true, showing: { film: true, hall: true } },
        order: { createdAt: 'ASC', id: 'ASC' },
      })
    ).map((r) => this.toView(r));
  }
  async create(
    showingId: string,
    dto: CreateBookingDto,
    userId: string,
  ): Promise<Booking> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const showingRepo = manager.getRepository(ShowingEntity);
        const bookingRepo = manager.getRepository(BookingEntity);
        const seatRepo = manager.getRepository(BookingSeatEntity);
        const showing = await showingRepo.findOne({
          where: { id: showingId },
          relations: { hall: true, film: true },
        });
        if (!showing)
          throw new NotFoundException(`Сеанс з id ${showingId} не знайдено`);
        const seats: Seat[] = dto.seats.map(({ row, seat }) => ({ row, seat }));
        const outside = seats.filter(
          (s) => !this.hallsService.hasSeat(showing.hall, s),
        );
        if (outside.length)
          throw new BadRequestException(
            `Місць немає в залі "${showing.hall.name}": ${outside.map(seatLabel).join('; ')}`,
          );
        const totalPrice = showing.price * seats.length;
        if (!Number.isSafeInteger(totalPrice) || totalPrice > MAX_INT)
          throw new BadRequestException(
            'Загальна сума бронювання перевищує допустиме значення',
          );
        const booking = await bookingRepo.save(
          bookingRepo.create({ userId, showingId, totalPrice }),
        );
        const seatRows = seats.map((seat) =>
          seatRepo.create({
            bookingId: booking.id,
            showingId,
            row: seat.row,
            seat: seat.seat,
          }),
        );
        await seatRepo.insert(seatRows);
        booking.seats = seatRows;
        booking.showing = showing;
        return this.toView(booking);
      });
    } catch (error: unknown) {
      if (!(error instanceof QueryFailedError)) throw error;
      const pgError = error.driverError as {
        code?: string;
        constraint?: string;
      };
      if (
        pgError.code === '23503' &&
        ['FK_bookings_user_id', 'FK_bookings_user'].includes(
          pgError.constraint ?? '',
        )
      )
        throw new UnauthorizedException();
      if (
        pgError.code === '23505' &&
        pgError.constraint === 'uq_booking_seats_showing_row_seat'
      )
        throw new ConflictException('Одне або кілька місць уже заброньовані');
      throw error;
    }
  }
  async getSeatMap(showingId: string): Promise<SeatStatus[]> {
    const showing = await this.showings.findOne({
      where: { id: showingId },
      relations: { hall: true },
    });
    if (!showing)
      throw new NotFoundException(`Сеанс з id ${showingId} не знайдено`);
    const booked = new Set(
      (await this.bookingSeats.findBy({ showingId })).map(seatKey),
    );
    return this.hallsService
      .getSeats(showing.hall)
      .map((s) => ({ ...s, isBooked: booked.has(seatKey(s)) }));
  }
  async remove(id: string, user: AuthUser): Promise<void> {
    const booking = await this.bookings.findOneBy({ id });
    if (!booking)
      throw new NotFoundException(`Бронювання з id ${id} не знайдено`);
    if (user.role !== 'admin' && booking.userId !== user.id)
      throw new ForbiddenException('Бронювання належить іншому користувачу');
    await this.bookings.delete(id);
  }
  private async requireShowing(id: string): Promise<ShowingEntity> {
    const showing = await this.showings.findOneBy({ id });
    if (!showing) throw new NotFoundException(`Сеанс з id ${id} не знайдено`);
    return showing;
  }
  private toView(row: BookingEntity): Booking {
    const result: Booking = {
      id: row.id,
      userId: row.userId,
      showingId: row.showingId,
      seats: (row.seats ?? []).map((s) => ({ row: s.row, seat: s.seat })),
      totalPrice: row.totalPrice,
      createdAt: row.createdAt.toISOString(),
    };
    if (row.showing?.film && row.showing.hall)
      result.showing = {
        id: row.showing.id,
        filmTitle: row.showing.film.title,
        hallName: row.showing.hall.name,
        startsAt: row.showing.startsAt.toISOString(),
        price: row.showing.price,
      };
    return result;
  }
}
