# CAP Chat - Intelligent Data Analytics Platform

A sophisticated SAP CAP-based application that combines natural language processing with data visualization capabilities. This project enables users to interact with business data through chat-based queries and generate interactive visualizations.

## 🚀 Features

- **Natural Language Queries**: Ask questions about your data in plain English
- **Interactive Visualizations**: Generate charts and tables from your queries
- **Multi-format Support**: Line charts, bar charts, area charts, scatter plots, and pie charts
- **Data Dashboard**: Save and manage your favorite visualizations
- **Real-time Data Processing**: Live data updates and query execution
- **SQLite & HANA Support**: Flexible database backend options

## 📁 Project Structure

| File or Folder | Purpose |
|----------------|---------|
| `app/` | Frontend UI components and dashboard |
| `db/` | Data models for Sales, Products, Customers, Orders |
| `srv/` | CAP services for chat, data processing, and visualization |
| `pyviz/` | Python FastAPI service for chart generation |
| `scripts/` | Data generation and seeding utilities |
| `env/` | Environment configuration files |

## 🛠 Prerequisites

- Node.js >= 20
- Python 3.8+ (for visualization service)
- SAP CDS CLI
- SQLite (included) or SAP HANA

## 🚀 Quick Start

### 1. Install Dependencies
```bash
npm install
pip install -r pyviz/requirements.txt
```

### 2. Deploy Database
```bash
npm run deploy
```

### 3. Start Development Server
```bash
npm run watch
```

### 4. Start Visualization Service (in separate terminal)
```bash
cd pyviz
python main.py
```

## 📊 Available Scripts

| Command | Description |
|---------|-------------|
| `npm start` | Start production server |
| `npm run watch` | Start development server with live reload |
| `npm run deploy` | Deploy to SQLite database |
| `npm run seed:big` | Generate large dataset for testing |
| `npm run deploy:big` | Deploy to big database |
| `npm run watch:big` | Watch with big database |

## 🔧 Configuration

The application supports multiple environments:

- **Development**: Uses SQLite with dummy authentication
- **Production**: Uses SAP HANA with XSUAA authentication

Configure your database connection in the `cds.requires` section of `package.json`.

### Security Configuration

For production deployment, copy `xs-security.json.template` to `xs-security.json` and customize:

```bash
cp xs-security.json.template xs-security.json
```

The security descriptor defines role-based access control:

- **Customer**: Read access to own data
- **Sales**: Read/write access to sales data and dashboards
- **Admin**: Full access to all data and system configuration  
- **Viewer**: Read-only access to dashboards and reports

Configure OAuth2 redirect URIs in `xs-security.json` for your specific BTP landscape.

## 📈 Data Model

The application includes pre-built entities for:

- **Sales**: Monthly sales data with products and quantities
- **Products**: Product catalog with categories and pricing
- **Customers**: Customer information with tier classification
- **Orders & OrderItems**: Complete order management system

## 🤖 Chat Interface

Ask natural language questions like:
- "Show me sales by month"
- "Which products sell the most?"
- "Create a chart of customer distribution by city"
- "What are the top selling products this year?"

## 🎨 Visualization Types

- **Line Charts**: Time series and trend analysis
- **Bar Charts**: Categorical comparisons
- **Area Charts**: Cumulative data visualization
- **Scatter Plots**: Correlation analysis
- **Pie Charts**: Proportion and percentage views

## 🚀 Deployment

For SAP Business Technology Platform deployment:

1. Configure HANA database connection
2. Set up XSUAA authentication
3. Deploy using `cf push` or BTP deployment tools

## 📚 Learn More

- [SAP CAP Documentation](https://cap.cloud.sap/docs/)
- [SAP BTP Documentation](https://help.sap.com/docs/btp)
- [FastAPI Documentation](https://fastapi.tiangolo.com/)
- [Matplotlib Documentation](https://matplotlib.org/)
