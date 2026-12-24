import { ApiProperty } from '@nestjs/swagger';
import { Seat } from '../../halls/entities/seat.entity';
import { ShowingView } from '../../showings/entities/showing.entity';
export class Booking {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ format: 'uuid' }) showingId!: string;
  @ApiProperty({ type: [Seat] }) seats!: Seat[];
  @ApiProperty({ type: ShowingView, required: false }) showing?: ShowingView;
  @ApiProperty({ example: 25000 }) totalPrice!: number;
  @ApiProperty({ example: '2026-10-22T11:00:00.000Z' }) createdAt!: string;
}
export class SeatStatus extends Seat {
  @ApiProperty({ example: false }) isBooked!: boolean;
}
