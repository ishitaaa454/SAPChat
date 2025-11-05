// srv/sql.js
const { execSalesSelect } = require('./lib/sql-exec');

module.exports = function () {
  this.on('RunSQL', async (req) => {
    try {
      return execSalesSelect(req.data.query);
    } catch (e) {
      return req.error(400, e.message);
    }
  });
};
