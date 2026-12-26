-- Guest ID photos now live in a private bucket; the row keeps the object key.
ALTER TABLE "ReservationGuest" ADD COLUMN "idDocumentKey" TEXT;
