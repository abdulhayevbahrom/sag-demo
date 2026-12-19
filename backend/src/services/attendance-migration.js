import mongoose from 'mongoose';
import { Employee, Settings } from '../models/management.js';

export async function migrateAttendanceSection() {
  await mongoose.connection.transaction(async session => {
    const settings = await Settings.findById('shop').select('+attendanceSectionsMigrated').session(session);
    if (settings?.attendanceSectionsMigrated) return;
    await Employee.updateMany({ role: 'admin', sections: { $type: 'array' } }, { $addToSet: { sections: '/davomat' } }, { session });
    await Settings.updateOne({ _id: 'shop' }, { $set: { attendanceSectionsMigrated: true } }, { session });
  });
}
