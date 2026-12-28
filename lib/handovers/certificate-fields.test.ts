import { findMatchingJobsByLiftNo, parseCertificateFields } from './certificate-fields';

const certificate = (liftLine: string) => `ინსპექტირების სერტიფიკატი № 0415-25
სამგზავრო ლიფტი Otis Electric Elevator Co.
${liftLine}
მისამართი: ქ. თბილისი
სამგზავრო ლიფტი შეესაბამება N 289 დადგენილება - „ტექნიკური რეგლამენტი ლიფტის უსაფრთხოების შესახებ“
ინსპექტირების ანგარიში № 0415-25
ინსპექტირების თარიღი: 21.02.2025 წ.
სერტ. გაცემის თარიღი: 04.04.2025
მოქმედებაშია 21.02.2028 წ`;

const jobs = Array.from({ length: 8 }, (_, i) => ({ jobName: `L000${i + 1}`, factoryNo: `K6NC0${409 + i}` }));

describe('parseCertificateFields', () => {
  it('reads every field of a certificate whose lift number has a space', () => {
    expect(parseCertificateFields(certificate('ლიფტი N K6NC 0409'))).toEqual({
      certificateNo: '0415-25',
      reportNo: '0415-25',
      liftNo: 'K6NC 0409',
      inspectionDate: '2025-02-21',
      issueDate: '2025-04-04',
      validUntil: '2028-02-21',
    });
  });

  it.each([
    ['ლიფტი № D022360E', 'D022360E'],
    ['ლიფტი №D022360E', 'D022360E'],
    ['ლიფტი No D022360E', 'D022360E'],
    ['ლიფტი No. D022360E', 'D022360E'],
    ['ლიფტი N: D022360E', 'D022360E'],
    ['ლიფტი - D022360E', 'D022360E'],
    ['ლიფტი D022360E', 'D022360E'],
    ['ლიფტი NE1234', 'NE1234'],
    ['ლიფტი № QHE - 5945', 'QHE - 5945'],
    ['ლიფტი № 2022/1407 L2', '2022/1407 L2'],
    ['ლიფტი N K6NС-0302 (Cyrillic С)', 'K6NC-0302'],
    ['ლიფტი N\nK6NC 0409', 'K6NC 0409'],
  ])('reads %j', (line, expected) => {
    expect(parseCertificateFields(certificate(line)).liftNo).toBe(expected);
  });

  it('prefers the marked number over a maker name with a digit', () => {
    expect(parseCertificateFields('ლიფტი Otis GEN2\nლიფტი N K6NC 0409').liftNo).toBe('K6NC 0409');
  });

  it('never takes the maker name as the lift number', () => {
    expect(parseCertificateFields(certificate('')).liftNo).toBeNull();
  });
});

describe('findMatchingJobsByLiftNo', () => {
  it('matches one job whatever the spacing', () => {
    expect(findMatchingJobsByLiftNo('K6NC 0412', jobs).map((job) => job.jobName)).toEqual(['L0004']);
  });

  it('matches a factory number typed with a Cyrillic letter', () => {
    expect(findMatchingJobsByLiftNo('K6NC-0302', [{ factoryNo: 'K6NС-0302' }])).toHaveLength(1);
  });

  it('finds nothing without a number', () => {
    expect(findMatchingJobsByLiftNo(null, jobs)).toEqual([]);
  });
});
